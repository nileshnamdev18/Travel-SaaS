import mongoose from 'mongoose';
import { PromoCode, IPromoCode } from '../models/PromoCode.model';
import { PromoRedemption } from '../models/PromoRedemption.model';
import { HolidayBooking } from '../models/HolidayBooking.model';
import { HolidayPackage, IHolidayPackage } from '../models/HolidayPackage.model';
import { sendBookingEmail } from './email.utils';

export function normalizePhone(phone?: string): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function normalizeEmail(email?: string): string {
  return (email || '').trim().toLowerCase();
}

function buildCustomerMatchConditions(customerId?: string, email?: string, phone?: string): Record<string, unknown>[] {
  const or: Record<string, unknown>[] = [];
  if (customerId && mongoose.Types.ObjectId.isValid(customerId)) {
    or.push({ customerId: new mongoose.Types.ObjectId(customerId) });
  }
  const normEmail = normalizeEmail(email);
  if (normEmail && normEmail !== 'guest@travelpulse.in') {
    or.push({ customerEmail: new RegExp(`^${normEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
  }
  const normPhone = normalizePhone(phone);
  if (normPhone && normPhone.length >= 7) {
    or.push({ customerPhone: new RegExp(`${normPhone}$`) });
  }
  return or;
}

export interface PromoValidationInput {
  code: string;
  packageId: string;
  bookingAmountUSD: number;
  customerId?: string;
  customerEmail?: string;
  customerPhone?: string;
  hasOtherOfferApplied?: boolean;
}

export interface PromoValidationResult {
  valid: boolean;
  reason?: string;
  promo?: IPromoCode;
  discountAmountUSD: number;
  finalAmountUSD: number;
}

/**
 * Pure server-side promo validation honoring repeat customer matching,
 * package/destination scoping, lookback window, limits, and redemptions.
 */
export async function validatePromoForCheckout(input: PromoValidationInput): Promise<PromoValidationResult> {
  const fail = (reason: string): PromoValidationResult => ({
    valid: false,
    reason,
    discountAmountUSD: 0,
    finalAmountUSD: input.bookingAmountUSD
  });

  const cleanCode = (input.code || '').trim().toUpperCase();
  if (!cleanCode) return fail('Please enter a promo code');

  const promo = await PromoCode.findOne({ code: cleanCode });
  if (!promo) return fail('Invalid promo code');
  if (!promo.isActive) return fail('Promo code is inactive');

  const now = new Date();
  if (promo.validFrom && now < new Date(promo.validFrom)) return fail('Promo code is not active yet');
  if (promo.validTo && now > new Date(promo.validTo)) return fail('Expired');

  if (promo.totalUsageLimit && promo.usageCount >= promo.totalUsageLimit) {
    return fail('Promo usage limit reached');
  }

  if (input.bookingAmountUSD < (promo.minBookingAmountUSD || 0)) {
    return fail(`Minimum booking amount of USD ${promo.minBookingAmountUSD} required`);
  }

  if (input.hasOtherOfferApplied && !promo.combinableWithOtherOffers) {
    return fail('Cannot be combined with other offers');
  }

  // Fetch target package
  const pkg = await HolidayPackage.findById(input.packageId).lean() as IHolidayPackage | null;
  if (!pkg) return fail('Package not found');

  // Check package / destination / category scope
  if (promo.appliesTo === 'specific_packages') {
    const allowed = (promo.targetPackageIds || []).some(id => id.toString() === pkg._id.toString());
    if (!allowed) return fail('Not applicable to this package');
  } else if (promo.appliesTo === 'destinations_categories') {
    const destMatch = (promo.targetDestinations || []).some(
      d => pkg.destination.toLowerCase().includes(d.trim().toLowerCase()) || (pkg.region || '').toLowerCase().includes(d.trim().toLowerCase())
    );
    const catMatch = (promo.targetCategories || []).some(
      c => (pkg.category || '').toLowerCase() === c.trim().toLowerCase() || (pkg.theme || '').toLowerCase() === c.trim().toLowerCase()
    );
    if (!destMatch && !catMatch) return fail('Not applicable to this package');
  }

  // Identify customer (required for repeat/new or per-customer limit checks)
  const customerOr = buildCustomerMatchConditions(input.customerId, input.customerEmail, input.customerPhone);
  if ((promo.eligibility !== 'everyone' || promo.perCustomerLimit > 0) && customerOr.length === 0) {
    return fail('Enter your email or phone number to verify promo eligibility');
  }

  // If auto-issued for a specific customer, check recipient lock
  if (promo.isAutoIssued && (promo.issuedToEmail || promo.issuedToPhone)) {
    const eMatch = promo.issuedToEmail && normalizeEmail(input.customerEmail) === normalizeEmail(promo.issuedToEmail);
    const pMatch = promo.issuedToPhone && normalizePhone(input.customerPhone) === normalizePhone(promo.issuedToPhone);
    if (!eMatch && !pMatch) {
      return fail('This reward code belongs to another customer');
    }
  }

  // Check per-customer redemption count (exclude released redemptions)
  if (promo.perCustomerLimit > 0 && customerOr.length > 0) {
    const redemptionOr: Record<string, unknown>[] = [];
    if (input.customerId && mongoose.Types.ObjectId.isValid(input.customerId)) {
      redemptionOr.push({ customerId: new mongoose.Types.ObjectId(input.customerId) });
    }
    const normEmail = normalizeEmail(input.customerEmail);
    if (normEmail && normEmail !== 'guest@travelpulse.in') redemptionOr.push({ customerEmail: normEmail });
    const normPhone = normalizePhone(input.customerPhone);
    if (normPhone && normPhone.length >= 7) redemptionOr.push({ customerPhone: normPhone });

    if (redemptionOr.length > 0) {
      const priorRedemptions = await PromoRedemption.countDocuments({
        promoId: promo._id,
        status: { $in: ['reserved', 'redeemed'] },
        $or: redemptionOr
      });
      if (priorRedemptions >= promo.perCustomerLimit) {
        return fail('Already used');
      }
    }
  }

  // Customer eligibility (prior confirmed/completed & paid bookings, never cancelled/unpaid/refunded)
  if (promo.eligibility !== 'everyone') {
    const bookingFilter: Record<string, unknown> = {
      status: { $in: ['confirmed', 'completed'] },
      paymentStatus: 'paid',
      $or: customerOr
    };

    if (promo.lookbackMonths && promo.lookbackMonths > 0) {
      const cutoff = new Date();
      cutoff.setMonth(cutoff.getMonth() - promo.lookbackMonths);
      bookingFilter.createdAt = { $gte: cutoff };
    }

    const qualifyingBookings = await HolidayBooking.find(bookingFilter)
      .populate('packageId', 'category theme destination')
      .lean();

    if (promo.eligibility === 'new_customers') {
      if (qualifyingBookings.length > 0) {
        return fail('Valid only for new customers');
      }
    } else if (promo.eligibility === 'repeat_customers') {
      if (qualifyingBookings.length === 0) {
        return fail('Valid only for returning customers');
      }
      if (promo.repeatCondition === 'same_package') {
        const hasSame = qualifyingBookings.some(b => {
          const bPkgId = typeof b.packageId === 'object' && b.packageId ? (b.packageId as any)._id?.toString() : String(b.packageId);
          return bPkgId === pkg._id.toString();
        });
        if (!hasSame) return fail('Valid only for returning customers who booked this package before');
      } else if (promo.repeatCondition === 'specific_package_or_category') {
        const hasMatchingEarlier = qualifyingBookings.some(b => {
          const bPkg: any = typeof b.packageId === 'object' ? b.packageId : null;
          const bPkgId = bPkg?._id?.toString() || String(b.packageId);
          const pkgMatch = (promo.repeatTargetPackageIds || []).some(id => id.toString() === bPkgId);
          const catMatch = bPkg && (promo.repeatTargetCategories || []).some(
            c => (bPkg.category || '').toLowerCase() === c.trim().toLowerCase() || (bPkg.theme || '').toLowerCase() === c.trim().toLowerCase()
          );
          return pkgMatch || catMatch;
        });
        if (!hasMatchingEarlier) return fail('Valid only for returning customers of eligible earlier packages');
      }
    }
  }

  // Compute discount
  let discount = 0;
  if (promo.discountType === 'percentage') {
    discount = Math.round((input.bookingAmountUSD * promo.discountValue) / 100 * 100) / 100;
    if (promo.maxDiscountCapUSD && promo.maxDiscountCapUSD > 0) {
      discount = Math.min(discount, promo.maxDiscountCapUSD);
    }
  } else {
    discount = Math.min(input.bookingAmountUSD, promo.discountValue);
  }
  const finalAmountUSD = Math.max(0, Math.round((input.bookingAmountUSD - discount) * 100) / 100);

  return {
    valid: true,
    promo,
    discountAmountUSD: discount,
    finalAmountUSD
  };
}

/**
 * Releases any active promo redemption for a cancelled/failed booking.
 */
export async function releaseRedemptionForBooking(bookingId: string | mongoose.Types.ObjectId, reason: string): Promise<void> {
  const redemptions = await PromoRedemption.find({
    bookingId,
    status: { $in: ['reserved', 'redeemed'] }
  });
  for (const r of redemptions) {
    r.status = 'released';
    r.releasedAt = new Date();
    r.releaseReason = reason;
    await r.save();
    await PromoCode.updateOne({ _id: r.promoId, usageCount: { $gt: 0 } }, { $inc: { usageCount: -1 } });
  }
}

/**
 * Auto-issues a single-use repeat customer promo code (valid 75 days) when a booking is Completed.
 */
export async function autoIssueRepeatPromoOnCompletion(booking: any): Promise<IPromoCode | null> {
  if (!booking || booking.issuedPromoCode) return null;
  const suffix = Math.random().toString(36).substring(2, 7).toUpperCase();
  const code = `WELCOMEBACK-${suffix}`;
  const validTo = new Date();
  validTo.setDate(validTo.getDate() + 75);

  const created = await PromoCode.create({
    code,
    description: `Thank-you repeat reward for completing ${booking.packageTitle} (${booking.bookingRef})`,
    discountType: 'percentage',
    discountValue: 10,
    maxDiscountCapUSD: 150,
    appliesTo: 'all',
    eligibility: 'repeat_customers',
    repeatCondition: 'any',
    validFrom: new Date(),
    validTo,
    totalUsageLimit: 1,
    perCustomerLimit: 1,
    minBookingAmountUSD: 100,
    isActive: true,
    combinableWithOtherOffers: false,
    isAutoIssued: true,
    issuedToEmail: normalizeEmail(booking.customerEmail),
    issuedToPhone: normalizePhone(booking.customerPhone)
  });

  await HolidayBooking.updateOne({ _id: booking._id }, { $set: { issuedPromoCode: code } });

  if (booking.customerEmail) {
    sendBookingEmail(
      booking.customerEmail,
      `Your Exclusive 10% Repeat Traveler Code: ${code}`,
      `<h2>Welcome back from ${booking.packageTitle}!</h2>
       <p>Thank you for traveling with TravelPulse. Enjoy <strong>10% OFF (up to USD 150)</strong> on your next holiday!</p>
       <p>Your single-use code: <strong style="font-size:18px;color:#0F4CA4">${code}</strong></p>
       <p>Valid until: ${validTo.toDateString()}</p>`
    ).catch(() => {});
  }

  return created;
}
