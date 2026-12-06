import { Router, Request, Response } from 'express';
import { PromoCode } from '../models/PromoCode.model';
import { PromoRedemption } from '../models/PromoRedemption.model';
import { authenticate, requireAdmin, AuthRequest } from '../middleware/auth.middleware';
import { validatePromoForCheckout } from '../utils/promo.utils';

const router = Router();

// ─── POST /api/promos/validate (Public Checkout Validation) ──────────────────
router.post('/validate', async (req: Request, res: Response): Promise<void> => {
  try {
    let customerId: string | undefined;
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      try {
        const jwt = require('jsonwebtoken');
        const decoded: any = jwt.verify(authHeader.slice(7), process.env.JWT_SECRET || 'travelpulse_secret');
        customerId = decoded.userId || decoded.id || decoded._id;
      } catch { /* guest */ }
    }

    const { code, packageId, bookingAmountUSD, customerEmail, customerPhone, hasOtherOfferApplied } = req.body || {};
    if (!code || !packageId) {
      res.status(400).json({ success: false, message: 'Promo code and packageId are required' });
      return;
    }

    const result = await validatePromoForCheckout({
      code: String(code),
      packageId: String(packageId),
      bookingAmountUSD: Number(bookingAmountUSD) || 0,
      customerId,
      customerEmail: customerEmail ? String(customerEmail) : undefined,
      customerPhone: customerPhone ? String(customerPhone) : undefined,
      hasOtherOfferApplied: Boolean(hasOtherOfferApplied)
    });

    if (!result.valid) {
      res.status(400).json({ success: false, message: result.reason, data: result });
      return;
    }

    res.json({
      success: true,
      data: {
        valid: true,
        code: result.promo!.code,
        description: result.promo!.description,
        discountType: result.promo!.discountType,
        discountValue: result.promo!.discountValue,
        discountAmountUSD: result.discountAmountUSD,
        finalAmountUSD: result.finalAmountUSD
      }
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Error validating promo code' });
  }
});

// ─── Admin Routes ─────────────────────────────────────────────────────────────
router.get('/', authenticate, requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { search, active } = req.query as Record<string, string>;
    const filter: Record<string, unknown> = {};
    if (active === 'true') filter.isActive = true;
    if (active === 'false') filter.isActive = false;
    if (search) {
      filter.$or = [
        { code: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } }
      ];
    }
    const promos = await PromoCode.find(filter)
      .sort({ createdAt: -1 })
      .populate('targetPackageIds', 'title destination packageCode')
      .populate('repeatTargetPackageIds', 'title destination packageCode')
      .lean();
    res.json({ success: true, data: promos });
  } catch {
    res.status(500).json({ success: false, message: 'Error fetching promo codes' });
  }
});

router.get('/redemptions/all', authenticate, requireAdmin, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const items = await PromoRedemption.find()
      .sort({ createdAt: -1 })
      .limit(100)
      .populate('bookingId', 'bookingRef packageTitle status')
      .lean();
    res.json({ success: true, data: items });
  } catch {
    res.status(500).json({ success: false, message: 'Error fetching redemptions' });
  }
});

router.post('/', authenticate, requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const body = { ...req.body, createdBy: req.user!._id };
    if (body.code) body.code = String(body.code).trim().toUpperCase();
    const created = await PromoCode.create(body);
    res.status(201).json({ success: true, data: created });
  } catch (err: any) {
    if (err?.code === 11000) {
      res.status(400).json({ success: false, message: 'A promo code with that code already exists' });
      return;
    }
    res.status(500).json({ success: false, message: err?.message || 'Error creating promo code' });
  }
});

router.patch('/:id', authenticate, requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const payload = { ...req.body };
    delete payload._id;
    if (payload.code) payload.code = String(payload.code).trim().toUpperCase();
    const updated = await PromoCode.findByIdAndUpdate(req.params.id, payload, { new: true, runValidators: true });
    if (!updated) {
      res.status(404).json({ success: false, message: 'Promo code not found' });
      return;
    }
    res.json({ success: true, data: updated });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Error updating promo code' });
  }
});

router.delete('/:id', authenticate, requireAdmin, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    await PromoCode.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: 'Promo code deleted' });
  } catch {
    res.status(500).json({ success: false, message: 'Error deleting promo code' });
  }
});

export default router;
