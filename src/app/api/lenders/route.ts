import { NextResponse } from 'next/server';
import { DEFAULT_AVANI_LENDERS } from '@/models/Lender';
import { requireAuth, requireRole, CrmSession } from '@/lib/auth';
import {
  CrmSheetsService,
  systemConfigRepository,
  sanitizeCellForSheets,
  SheetsCrmError
} from '@/lib/google-sheets';

const LENDER_CONFIG_PREFIX = 'LENDER_CATALOG_';

export interface CatalogLenderItem {
  lenderId: string;
  name: string;
  shortCode: string;
  lenderType: string;
  categories: string[];
  minAmount: number;
  maxAmount: number;
  indicativeRoi?: string;
  processingFee?: string;
  website?: string;
  contactPerson?: {
    name?: string;
    phone?: string;
    email?: string;
  };
  notes?: string;
  isActive: boolean;
  restricted?: boolean;
  source?: 'DEFAULT_CATALOG' | 'CUSTOM_SHEETS';
}

function normalizeDefaultLenders(): CatalogLenderItem[] {
  return DEFAULT_AVANI_LENDERS.map((d) => ({
    lenderId: String(d.lenderId || ''),
    name: String(d.name || ''),
    shortCode: String(d.shortCode || ''),
    lenderType: 'Partner Bank / NBFC',
    categories: Array.isArray(d.categories) ? d.categories : [],
    minAmount: Number(d.minAmount) || 50000,
    maxAmount: Number(d.maxAmount) || 50000000,
    indicativeRoi: d.indicativeRoi,
    processingFee: d.processingFee,
    isActive: d.isActive !== false,
    source: 'DEFAULT_CATALOG'
  }));
}

async function listMergedCatalogLenders(): Promise<CatalogLenderItem[]> {
  const map = new Map<string, CatalogLenderItem>();
  for (const item of normalizeDefaultLenders()) {
    map.set(item.lenderId, item);
  }

  try {
    const configRows = await systemConfigRepository.findAll();
    for (const row of configRows) {
      if (!row.config_key || !row.config_key.startsWith(LENDER_CONFIG_PREFIX)) continue;
      try {
        const parsed = JSON.parse(row.config_value);
        if (parsed && parsed.n) {
          const item: CatalogLenderItem = {
            lenderId: parsed.id || row.config_key.slice(LENDER_CONFIG_PREFIX.length),
            name: String(parsed.n),
            shortCode: String(parsed.sc || ''),
            lenderType: String(parsed.tp || 'Partner Bank / NBFC'),
            categories: Array.isArray(parsed.cat) ? parsed.cat : ['Business Loan'],
            minAmount: Number(parsed.min) || 50000,
            maxAmount: Number(parsed.max) || 50000000,
            indicativeRoi: parsed.roi || '9.5%–14.5% p.a.',
            processingFee: parsed.fee || '0.5%–2% + GST',
            website: parsed.web || undefined,
            contactPerson:
              parsed.cn || parsed.cp || parsed.ce
                ? { name: parsed.cn, phone: parsed.cp, email: parsed.ce }
                : undefined,
            notes: parsed.nt || undefined,
            isActive: parsed.act !== false,
            source: 'CUSTOM_SHEETS'
          };
          map.set(item.lenderId, item);
        }
      } catch {
        // Ignore non-JSON config entries safely
      }
    }
  } catch {
    // If SYSTEM_CONFIG cannot be read, return default catalog cleanly
  }

  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function sanitizeLenderForRole(item: CatalogLenderItem, session: CrmSession): CatalogLenderItem {
  if (session.role !== 'TELECALLER') {
    return item;
  }
  return {
    lenderId: item.lenderId,
    name: item.name,
    shortCode: item.shortCode,
    lenderType: item.lenderType,
    categories: item.categories,
    minAmount: 0,
    maxAmount: 0,
    isActive: item.isActive,
    restricted: true,
    source: item.source
  };
}

export async function GET(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    await CrmSheetsService.assertHealthy();
    const { searchParams } = new URL(req.url);
    const category = searchParams.get('category');
    const q = searchParams.get('q');
    const includeInactive = searchParams.get('includeInactive') === 'true' && auth.session.role === 'ADMIN';

    let catalog = await listMergedCatalogLenders();
    if (!includeInactive) {
      catalog = catalog.filter((l) => l.isActive);
    }
    if (category) {
      const catLower = category.toLowerCase();
      catalog = catalog.filter((l) => l.categories.some((c) => c.toLowerCase().includes(catLower)));
    }
    if (q) {
      const qLower = q.trim().toLowerCase();
      catalog = catalog.filter(
        (l) =>
          l.name.toLowerCase().includes(qLower) ||
          l.shortCode.toLowerCase().includes(qLower) ||
          l.lenderType.toLowerCase().includes(qLower)
      );
    }

    const sanitized = catalog.map((l) => sanitizeLenderForRole(l, auth.session));
    return NextResponse.json({
      success: true,
      source: 'GOOGLE_SHEETS_CATALOG',
      count: sanitized.length,
      lenders: sanitized
    });
  } catch (error: any) {
    const status = error instanceof SheetsCrmError ? error.httpStatus : 500;
    const code = error instanceof SheetsCrmError ? error.code : 'INTERNAL_ERROR';
    return NextResponse.json({ success: false, error: code, message: error?.message || 'Internal server error' }, { status });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireRole(req, ['ADMIN', 'ADVISOR']);
    if (!auth.ok) return auth.response;

    await CrmSheetsService.assertHealthy();
    const body = await req.json();

    const rawName = String(body.name || '').trim();
    if (rawName.length < 2) {
      return NextResponse.json(
        { success: false, error: 'VALIDATION_ERROR', message: 'Lender name is required (min 2 characters).' },
        { status: 400 }
      );
    }

    const cleanName = sanitizeCellForSheets('lender_name', rawName, { maxLength: 80 });
    const rawCats = Array.isArray(body.categories)
      ? body.categories
      : typeof body.categories === 'string' && body.categories.trim()
        ? body.categories.split(',').map((s: string) => s.trim())
        : [];
    const categories = rawCats.map((c: unknown) => sanitizeCellForSheets('lender_category', c, { maxLength: 60 })).filter(Boolean);
    if (categories.length === 0) {
      return NextResponse.json(
        { success: false, error: 'VALIDATION_ERROR', message: 'At least one supported loan product category is required.' },
        { status: 400 }
      );
    }

    const shortCode = sanitizeCellForSheets(
      'short_code',
      body.shortCode || cleanName.replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase() || 'LENDER',
      { maxLength: 16 }
    ).toUpperCase();

    const existingCatalog = await listMergedCatalogLenders();
    const dup = existingCatalog.find(
      (l) => l.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (dup) {
      return NextResponse.json(
        {
          success: false,
          error: 'DUPLICATE_LENDER',
          message: `Lender "${cleanName}" already exists in the catalog (${dup.lenderId}).`
        },
        { status: 409 }
      );
    }

    const lenderId = `LEN-${shortCode.slice(0, 6)}-${Date.now().toString().slice(-4)}`;
    const lenderType = sanitizeCellForSheets('lender_type', body.lenderType || 'Partner Bank / NBFC', { maxLength: 40 });
    const contactName = body.contactPerson?.name ? sanitizeCellForSheets('contact_name', body.contactPerson.name, { maxLength: 50 }) : undefined;
    const contactPhone = body.contactPerson?.phone ? sanitizeCellForSheets('contact_phone', body.contactPerson.phone, { maxLength: 20 }) : undefined;
    const contactEmail = body.contactPerson?.email ? sanitizeCellForSheets('contact_email', body.contactPerson.email, { maxLength: 60 }) : undefined;
    const website = body.website ? sanitizeCellForSheets('website', body.website, { maxLength: 80 }) : undefined;
    const indicativeRoi = sanitizeCellForSheets('indicative_roi', body.indicativeRoi || '9.5%–14.0% p.a.', { maxLength: 30 });
    const notes = body.notes ? sanitizeCellForSheets('notes', body.notes, { maxLength: 100 }) : undefined;
    const isActive = body.status ? String(body.status).toUpperCase() !== 'INACTIVE' : body.isActive !== false;

    const compactRecord = {
      id: lenderId,
      n: cleanName,
      sc: shortCode,
      tp: lenderType,
      cat: categories.slice(0, 6),
      roi: indicativeRoi,
      web: website,
      cn: contactName,
      cp: contactPhone,
      ce: contactEmail,
      nt: notes,
      act: isActive
    };

    const serialized = JSON.stringify(compactRecord);
    if (serialized.length > 480) {
      return NextResponse.json(
        { success: false, error: 'VALIDATION_ERROR', message: 'Lender details exceed storage limit; shorten notes or website.' },
        { status: 400 }
      );
    }

    await systemConfigRepository.upsert({
      config_key: `${LENDER_CONFIG_PREFIX}${lenderId}`,
      config_value: serialized,
      updated_at: new Date().toISOString()
    });

    const createdItem: CatalogLenderItem = {
      lenderId,
      name: cleanName,
      shortCode,
      lenderType,
      categories,
      minAmount: 50000,
      maxAmount: 50000000,
      indicativeRoi,
      processingFee: '0.5%–2% + GST',
      website,
      contactPerson:
        contactName || contactPhone || contactEmail
          ? { name: contactName, phone: contactPhone, email: contactEmail }
          : undefined,
      notes,
      isActive,
      source: 'CUSTOM_SHEETS'
    };

    return NextResponse.json({ success: true, lender: createdItem }, { status: 201 });
  } catch (error: any) {
    const status = error instanceof SheetsCrmError ? error.httpStatus : 500;
    const code = error instanceof SheetsCrmError ? error.code : 'INTERNAL_ERROR';
    return NextResponse.json({ success: false, error: code, message: error?.message || 'Internal server error' }, { status });
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireRole(req, ['ADMIN']);
    if (!auth.ok) return auth.response;

    await CrmSheetsService.assertHealthy();
    const body = await req.json();
    const lenderId = String(body.lenderId || '').trim();
    if (!lenderId) {
      return NextResponse.json({ success: false, error: 'VALIDATION_ERROR', message: 'lenderId is required' }, { status: 400 });
    }

    const existingCatalog = await listMergedCatalogLenders();
    const current = existingCatalog.find((l) => l.lenderId === lenderId);
    if (!current) {
      return NextResponse.json({ success: false, error: 'NOT_FOUND', message: 'Lender not found' }, { status: 404 });
    }

    const updatedName = body.name ? sanitizeCellForSheets('lender_name', body.name, { maxLength: 80 }) : current.name;
    const updatedType = body.lenderType ? sanitizeCellForSheets('lender_type', body.lenderType, { maxLength: 40 }) : current.lenderType;
    const updatedActive = body.status ? String(body.status).toUpperCase() !== 'INACTIVE' : body.isActive ?? current.isActive;
    const updatedNotes = body.notes !== undefined ? sanitizeCellForSheets('notes', body.notes, { maxLength: 100 }) : current.notes;
    const updatedCategories = Array.isArray(body.categories) && body.categories.length > 0
      ? body.categories.map((c: unknown) => sanitizeCellForSheets('lender_category', c, { maxLength: 60 }))
      : current.categories;

    const compactRecord = {
      id: current.lenderId,
      n: updatedName,
      sc: current.shortCode,
      tp: updatedType,
      cat: updatedCategories.slice(0, 6),
      roi: body.indicativeRoi ? sanitizeCellForSheets('indicative_roi', body.indicativeRoi, { maxLength: 30 }) : current.indicativeRoi,
      web: body.website !== undefined ? sanitizeCellForSheets('website', body.website, { maxLength: 80 }) : current.website,
      cn: body.contactPerson?.name ?? current.contactPerson?.name,
      cp: body.contactPerson?.phone ?? current.contactPerson?.phone,
      ce: body.contactPerson?.email ?? current.contactPerson?.email,
      nt: updatedNotes,
      act: updatedActive
    };

    await systemConfigRepository.upsert({
      config_key: `${LENDER_CONFIG_PREFIX}${current.lenderId}`,
      config_value: JSON.stringify(compactRecord),
      updated_at: new Date().toISOString()
    });

    return NextResponse.json({
      success: true,
      lender: {
        ...current,
        name: updatedName,
        lenderType: updatedType,
        categories: updatedCategories,
        isActive: updatedActive,
        notes: updatedNotes
      }
    });
  } catch (error: any) {
    const status = error instanceof SheetsCrmError ? error.httpStatus : 500;
    const code = error instanceof SheetsCrmError ? error.code : 'INTERNAL_ERROR';
    return NextResponse.json({ success: false, error: code, message: error?.message || 'Internal server error' }, { status });
  }
}
