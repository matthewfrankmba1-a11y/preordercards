import crypto from 'crypto';
import { NextResponse } from 'next/server';
import {
  markAllActiveListingsSold,
  latestBulkSoldBatch,
  restoreBulkSoldBatch,
  countActiveListings,
} from '../../../../../../lib/db';
import { requireSeller } from '../../../../../../lib/sellerAuthCore';
import { isSellerAdmin } from '../../../../../../lib/marketplaceCore';

// Clears the public marketplace in one action, and puts it back.
//
// Deliberately not the per-listing Remove, which deletes the listing row
// and every buyer-interest row attached to it: those rows are people's
// contact details and the record of who was interested. Marking sold hides
// the listings from the page — which filters on status 'active' — and
// destroys nothing.
function state() {
  const batch = latestBulkSoldBatch.get();
  return {
    activeCount: countActiveListings.get().c,
    // Only ever a batch this action created: nothing else writes
    // sold_batch, so a seller's own sale can never appear here.
    restorable: batch ? { batch: batch.batch, soldAt: batch.soldAt, count: batch.count } : null,
  };
}

export async function GET(request) {
  const { seller, error } = requireSeller(request);
  if (error) return NextResponse.json({ error: error.message }, { status: error.status });
  if (!isSellerAdmin(seller)) return NextResponse.json({ error: 'Admin access required.' }, { status: 403 });
  return NextResponse.json(state());
}

export async function POST(request) {
  const { seller, error } = requireSeller(request);
  if (error) return NextResponse.json({ error: error.message }, { status: error.status });
  if (!isSellerAdmin(seller)) return NextResponse.json({ error: 'Admin access required.' }, { status: 403 });

  const body = await request.json().catch(() => ({}));

  if (body?.action === 'restore') {
    const batch = latestBulkSoldBatch.get();
    if (!batch) return NextResponse.json({ error: 'There is no batch to restore.' }, { status: 400 });
    const result = restoreBulkSoldBatch.run({ batch: batch.batch });
    return NextResponse.json({ restored: result.changes, ...state() });
  }

  if (body?.action === 'sell-all') {
    const result = markAllActiveListingsSold.run({ batch: crypto.randomBytes(8).toString('hex') });
    if (result.changes === 0) {
      return NextResponse.json({ error: 'Nothing is for sale — there are no active listings.' }, { status: 400 });
    }
    return NextResponse.json({ marked: result.changes, ...state() });
  }

  return NextResponse.json({ error: 'action must be one of: sell-all, restore.' }, { status: 400 });
}
