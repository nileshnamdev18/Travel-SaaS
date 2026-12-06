import { Router, Response } from 'express';
import * as XLSX from 'xlsx';
import { HolidayBooking } from '../models/HolidayBooking.model';
import { HolidayPackage } from '../models/HolidayPackage.model';
import { User } from '../models/User.model';
import { ExportJob } from '../models/ExportJob.model';
import { authenticate, requireAdmin, AuthRequest } from '../middleware/auth.middleware';
import { sendBookingEmail } from '../utils/email.utils';

const router = Router();

// All admin routes require auth + super_admin role
router.use(authenticate, requireAdmin);

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const BOOKING_SORT_MAP: Record<string, Record<string, 1 | -1>> = {
  created_desc: { createdAt: -1 },
  created_asc: { createdAt: 1 },
  travel_asc: { travelDateFrom: 1, createdAt: -1 },
  travel_desc: { travelDateFrom: -1, createdAt: -1 },
  amount_desc: { totalAmountUSD: -1, createdAt: -1 },
  amount_asc: { totalAmountUSD: 1, createdAt: -1 },
  customer_asc: { customerName: 1, createdAt: -1 }
};

function buildBookingFilter(query: Record<string, string>): Record<string, unknown> {
  const { status, search } = query;
  const filter: Record<string, unknown> = {};
  if (status && status !== 'all') filter.status = status;
  if (search && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    filter.$or = [
      { customerName: rx },
      { customerEmail: rx },
      { customerPhone: rx },
      { bookingRef: rx },
      { packageTitle: rx },
      { promoCode: rx }
    ];
  }
  return filter;
}

const EXPORT_COLUMN_DEFS: Record<string, { label: string; extract: (b: any) => string | number }> = {
  bookingId: { label: 'Booking ID', extract: b => b.bookingRef || '' },
  customer: { label: 'Customer', extract: b => b.customerName || '' },
  phone: { label: 'Phone', extract: b => b.customerPhone || '' },
  email: { label: 'Email', extract: b => b.customerEmail || '' },
  package: { label: 'Package', extract: b => b.packageTitle || '' },
  travelDate: {
    label: 'Travel Date',
    extract: b => (b.travelDateFrom ? new Date(b.travelDateFrom).toISOString().split('T')[0] : '')
  },
  pax: { label: 'Pax', extract: b => `${b.adults || 0}A + ${b.children || 0}C` },
  amount: { label: 'Amount (USD)', extract: b => Number(b.totalAmountUSD || 0) },
  paidDue: {
    label: 'Paid / Due (USD)',
    extract: b => {
      const total = Number(b.totalAmountUSD || 0);
      const paid = b.paymentStatus === 'paid' && !b.amountPaidUSD ? total : Number(b.amountPaidUSD || 0);
      const due = Math.max(0, Math.round((total - paid) * 100) / 100);
      return `Paid $${paid} / Due $${due}`;
    }
  },
  stage: { label: 'Stage', extract: b => b.status || '' },
  promoUsed: { label: 'Promo Used', extract: b => b.promoCode || '—' },
  createdDate: {
    label: 'Created Date',
    extract: b => (b.createdAt ? new Date(b.createdAt).toISOString().replace('T', ' ').slice(0, 16) : '')
  }
};

function buildExportBuffer(rows: any[], columns: string[], format: 'csv' | 'xlsx'): Buffer {
  const validCols = columns.filter(c => EXPORT_COLUMN_DEFS[c]);
  const activeCols = validCols.length > 0 ? validCols : Object.keys(EXPORT_COLUMN_DEFS);

  const sheetData = rows.map(b => {
    const obj: Record<string, string | number> = {};
    for (const col of activeCols) {
      const def = EXPORT_COLUMN_DEFS[col];
      obj[def.label] = def.extract(b);
    }
    return obj;
  });

  if (format === 'csv') {
    const headers = activeCols.map(c => EXPORT_COLUMN_DEFS[c].label);
    const escapeCsv = (val: unknown) => {
      const str = String(val ?? '');
      return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const lines = [headers.map(escapeCsv).join(',')];
    for (const row of sheetData) {
      lines.push(headers.map(h => escapeCsv(row[h])).join(','));
    }
    return Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8');
  }

  const ws = XLSX.utils.json_to_sheet(sheetData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Bookings');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

// ─── GET /api/admin/dashboard ─────────────────────────────────────────────────
router.get('/dashboard', async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const [
      totalPackages, activePackages, totalBookings,
      confirmedBookings, pendingBookings, totalCustomers,
      recentBookings
    ] = await Promise.all([
      HolidayPackage.countDocuments(),
      HolidayPackage.countDocuments({ isActive: true }),
      HolidayBooking.countDocuments(),
      HolidayBooking.countDocuments({ status: 'confirmed' }),
      HolidayBooking.countDocuments({ status: { $in: ['inquiry_received', 'customizing', 'quote_sent'] } }),
      User.countDocuments({ role: 'customer' }),
      HolidayBooking.find().sort({ createdAt: -1 }).limit(10).lean()
    ]);

    const revenueAgg = await HolidayBooking.aggregate([
      { $match: { status: { $in: ['confirmed', 'completed'] } } },
      { $group: { _id: null, total: { $sum: '$totalAmountUSD' } } }
    ]);
    const totalRevenue = revenueAgg[0]?.total || 0;

    res.json({
      success: true,
      data: {
        stats: { totalPackages, activePackages, totalBookings, confirmedBookings, pendingBookings, totalCustomers, totalRevenue },
        recentBookings
      }
    });
  } catch {
    res.status(500).json({ success: false, message: 'Error fetching dashboard data' });
  }
});

// ─── GET /api/admin/bookings ──────────────────────────────────────────────────
router.get('/bookings', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { page = '1', limit = '20', sort = 'created_desc' } = req.query as Record<string, string>;
    const filter = buildBookingFilter(req.query as Record<string, string>);
    const sortSpec = BOOKING_SORT_MAP[sort] || BOOKING_SORT_MAP.created_desc;

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(200, Math.max(1, parseInt(limit)));
    const skip = (pageNum - 1) * limitNum;

    let query = HolidayBooking.find(filter).sort(sortSpec).skip(skip).limit(limitNum);
    if (sort === 'customer_asc') {
      query = query.collation({ locale: 'en', strength: 2 });
    }

    const [bookings, total] = await Promise.all([
      query.lean(),
      HolidayBooking.countDocuments(filter)
    ]);

    res.json({
      success: true,
      data: bookings,
      pagination: { total, page: pageNum, limit: limitNum, pages: Math.ceil(total / limitNum) }
    });
  } catch {
    res.status(500).json({ success: false, message: 'Error fetching bookings' });
  }
});

// ─── POST /api/admin/bookings/export ──────────────────────────────────────────
router.post('/bookings/export', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const {
      format = 'csv',
      scope = 'filtered',
      filters = {},
      columns = Object.keys(EXPORT_COLUMN_DEFS),
      background = false
    } = req.body || {};

    const exportFormat: 'csv' | 'xlsx' = format === 'xlsx' ? 'xlsx' : 'csv';
    const filter = scope === 'all' ? {} : buildBookingFilter(filters as Record<string, string>);
    const sortKey = String((filters as any)?.sort || 'created_desc');
    const sortSpec = BOOKING_SORT_MAP[sortKey] || BOOKING_SORT_MAP.created_desc;
    const totalCount = await HolidayBooking.countDocuments(filter);

    const filename = `bookings_${scope}_${new Date().toISOString().slice(0, 10)}.${exportFormat}`;
    const isLarge = Boolean(background) || totalCount > 250;

    const job = await ExportJob.create({
      requestedBy: req.user!._id,
      requestedByName: req.user!.name,
      requestedByEmail: req.user!.email,
      format: exportFormat,
      scope,
      filters: { ...filters, sort: sortKey },
      columns,
      status: isLarge ? 'processing' : 'ready',
      rowCount: totalCount,
      filename
    });

    if (isLarge) {
      setImmediate(async () => {
        try {
          let q = HolidayBooking.find(filter).sort(sortSpec);
          if (sortKey === 'customer_asc') q = q.collation({ locale: 'en', strength: 2 });
          const rows = await q.lean();
          const buf = buildExportBuffer(rows, columns, exportFormat);
          await ExportJob.findByIdAndUpdate(job._id, {
            status: 'ready',
            rowCount: rows.length,
            fileDataBase64: buf.toString('base64'),
            completedAt: new Date()
          });
          sendBookingEmail(
            req.user!.email,
            `Bookings Export Ready (${rows.length} records)`,
            `<p>Hello ${req.user!.name},</p><p>Your background ${exportFormat.toUpperCase()} export (<strong>${filename}</strong>, ${rows.length} rows) is ready for download in the Super Admin Export History panel.</p>`
          ).catch(() => {});
        } catch (err: any) {
          await ExportJob.findByIdAndUpdate(job._id, { status: 'failed', error: err?.message || 'Export failed' });
        }
      });

      res.status(202).json({
        success: true,
        async: true,
        data: { jobId: job._id, status: 'processing', rowCount: totalCount, filename }
      });
      return;
    }

    let q = HolidayBooking.find(filter).sort(sortSpec);
    if (sortKey === 'customer_asc') q = q.collation({ locale: 'en', strength: 2 });
    const rows = await q.lean();
    const buf = buildExportBuffer(rows, columns, exportFormat);
    await ExportJob.findByIdAndUpdate(job._id, {
      rowCount: rows.length,
      fileDataBase64: buf.toString('base64'),
      completedAt: new Date()
    });

    res.setHeader('X-Export-Job-Id', job._id.toString());
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader(
      'Content-Type',
      exportFormat === 'xlsx'
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'text/csv; charset=utf-8'
    );
    res.send(buf);
  } catch (err: any) {
    res.status(500).json({ success: false, message: err?.message || 'Error exporting bookings' });
  }
});

// ─── GET /api/admin/exports (Audit Log + Job Status) ─────────────────────────
router.get('/exports', async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const jobs = await ExportJob.find()
      .sort({ createdAt: -1 })
      .limit(30)
      .select('-fileDataBase64')
      .lean();
    res.json({ success: true, data: jobs });
  } catch {
    res.status(500).json({ success: false, message: 'Error fetching export logs' });
  }
});

// ─── GET /api/admin/exports/:id/download ──────────────────────────────────────
router.get('/exports/:id/download', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const job = await ExportJob.findById(req.params.id).lean();
    if (!job || !job.fileDataBase64) {
      res.status(404).json({ success: false, message: 'Export file not ready or not found' });
      return;
    }
    const buf = Buffer.from(job.fileDataBase64, 'base64');
    res.setHeader('Content-Disposition', `attachment; filename="${job.filename}"`);
    res.setHeader(
      'Content-Type',
      job.format === 'xlsx'
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'text/csv; charset=utf-8'
    );
    res.send(buf);
  } catch {
    res.status(500).json({ success: false, message: 'Error downloading export' });
  }
});

// ─── GET /api/admin/users ─────────────────────────────────────────────────────
router.get('/users', async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const users = await User.find().sort({ createdAt: -1 }).select('-password').lean();
    res.json({ success: true, data: users });
  } catch {
    res.status(500).json({ success: false, message: 'Error fetching users' });
  }
});

// ─── PATCH /api/admin/users/:id/toggle ───────────────────────────────────────
router.patch('/users/:id/toggle', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) { res.status(404).json({ success: false, message: 'User not found' }); return; }
    if (user._id.toString() === req.user!._id.toString()) {
      res.status(400).json({ success: false, message: 'Cannot deactivate your own account' });
      return;
    }
    user.isActive = !user.isActive;
    await user.save();
    res.json({ success: true, message: `User ${user.isActive ? 'activated' : 'deactivated'}`, data: user });
  } catch {
    res.status(500).json({ success: false, message: 'Error toggling user status' });
  }
});

// ─── GET /api/admin/packages ──────────────────────────────────────────────────
// Admin sees ALL packages with search, filters, sorting, and pagination
router.get('/packages', async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const {
      search = '',
      destination = 'all',
      status = 'all',
      duration = 'all',
      minPrice,
      maxPrice,
      sort = 'newest',
      page = '1',
      limit = '10'
    } = req.query as Record<string, string>;

    const filter: Record<string, unknown> = {};

    if (search.trim()) {
      const rx = new RegExp(escapeRegex(search.trim()), 'i');
      filter.$or = [
        { title: rx },
        { destination: rx },
        { region: rx },
        { packageCode: rx },
        { slug: rx },
        { tags: rx }
      ];
    }

    if (destination && destination !== 'all') {
      filter.destination = new RegExp(escapeRegex(destination), 'i');
    }

    if (status === 'active') {
      filter.$and = [
        ...(Array.isArray(filter.$and) ? filter.$and : []),
        { $or: [{ status: 'active' }, { status: { $exists: false }, isActive: true }] }
      ];
    } else if (status === 'draft') {
      filter.status = 'draft';
    } else if (status === 'archived') {
      filter.$and = [
        ...(Array.isArray(filter.$and) ? filter.$and : []),
        { $or: [{ status: 'archived' }, { status: { $exists: false }, isActive: false }] }
      ];
    }

    if (duration === 'short') filter.durationDays = { $lte: 3 };
    else if (duration === 'medium') filter.durationDays = { $gte: 4, $lte: 7 };
    else if (duration === 'long') filter.durationDays = { $gte: 8 };

    if (minPrice || maxPrice) {
      filter.basePrice = {} as Record<string, number>;
      if (minPrice) (filter.basePrice as Record<string, number>).$gte = Number(minPrice);
      if (maxPrice) (filter.basePrice as Record<string, number>).$lte = Number(maxPrice);
    }

    const pkgSortMap: Record<string, Record<string, 1 | -1>> = {
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      price_asc: { basePrice: 1, createdAt: -1 },
      price_desc: { basePrice: -1, createdAt: -1 },
      name_asc: { title: 1 },
      most_booked: { bookingsCount: -1, createdAt: -1 },
      updated_desc: { updatedAt: -1 }
    };
    const sortSpec = pkgSortMap[sort] || pkgSortMap.newest;

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit)));
    const skip = (pageNum - 1) * limitNum;

    let query = HolidayPackage.find(filter)
      .sort(sortSpec)
      .skip(skip)
      .limit(limitNum)
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email');
    if (sort === 'name_asc') {
      query = query.collation({ locale: 'en', strength: 2 });
    }

    const [packages, total, destinations] = await Promise.all([
      query.lean(),
      HolidayPackage.countDocuments(filter),
      HolidayPackage.distinct('destination')
    ]);

    res.json({
      success: true,
      data: packages,
      pagination: { total, page: pageNum, limit: limitNum, pages: Math.ceil(total / limitNum) },
      facets: { destinations }
    });
  } catch {
    res.status(500).json({ success: false, message: 'Error fetching packages' });
  }
});

export default router;
