import {catalogUuid} from './catalog-sync.js';

const fail=(status,code,message)=>{throw Object.assign(new Error(message),{status,code});};

export async function purchaseSupplier(client, supplierId, transaction, permissions) {
  if (!permissions.has('inventory.view')) fail(403,'PERMISSION_DENIED','Supplier access is required.');
  if (transaction.direction !== 'expense' || transaction.type !== 'purchase') {
    fail(400,'SUPPLIER_PURCHASE_REQUIRED','Suppliers can only be linked to purchase expenses.');
  }
  const id = catalogUuid(supplierId);
  const {rows:[supplier]} = await client.query('SELECT id,name FROM suppliers WHERE id=$1 FOR KEY SHARE',[id]);
  if (!supplier) fail(409,'SYNC_DEPENDENCY_PENDING','This supplier is unavailable. Sync or select a current supplier.');
  return supplier;
}

export async function linkPurchaseSupplier(client, current, review, permissions) {
  if (!Object.hasOwn(review,'expected_supplier_id')) fail(400,'SUPPLIER_REVIEW_REQUIRED','Review the current supplier link before saving.');
  const expected = review.expected_supplier_id === null ? null : catalogUuid(review.expected_supplier_id);
  const supplier = await purchaseSupplier(client,review.supplier_id,current,permissions);
  if ((current.supplier_id ?? null) !== expected) {
    fail(409,'SUPPLIER_LINK_CHANGED','The supplier link changed. Refresh the Ledger and review it again.');
  }
  const {rows:[updated]}=await client.query(
    'UPDATE transactions SET supplier_id=$1 WHERE id=$2 AND supplier_id IS NOT DISTINCT FROM $3 RETURNING *',
    [supplier.id,current.id,expected],
  );
  if (!updated) fail(409,'SUPPLIER_LINK_CHANGED','The supplier link changed. Refresh the Ledger and review it again.');
  return updated;
}
