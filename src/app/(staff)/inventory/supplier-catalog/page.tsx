import { loadSupplierConnections, supplierContext } from '@/lib/supplier-catalog/server'
import { loadVendors } from '@/lib/inventory/receiving-server'
import SupplierCatalog from './content'

/**
 * /inventory/supplier-catalog — a supplier's catalog (Quality Gold, …) to look
 * up and quote, kept apart from store inventory (patches/0217; Eddy,
 * 2026-12-09). Permission 'inventory.supplier_catalog' (managers by default).
 */
export default async function SupplierCatalogPage() {
  const { tenantId } = await supplierContext()
  const [connections, vendors] = await Promise.all([loadSupplierConnections(tenantId), loadVendors(tenantId)])
  return (
    <SupplierCatalog
      connections={connections}
      vendors={vendors.filter((v) => v.is_active).map((v) => ({ id: v.id, name: v.name }))}
    />
  )
}
