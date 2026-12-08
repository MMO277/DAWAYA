import React, { useMemo, useState } from 'react';
import { UnslopIcon } from './UnslopIcons';
import { isPlatformAdminRole, useAuth } from './authContext';
import { downloadPharmacyStockTemplateCsv, parseSpreadsheetFile } from './pharmacySheetImporter';
import {
  getDawayaSearchSuggestions,
  useDawayaDrugDatabase,
} from './dawayaDrugDatabaseService';
import {
  DrugWarehouse,
  WarehousePurchaseOrder,
  unitsToBaseTablets,
  useDawayaCommerce,
} from './dawayaCommerceStore';

const PO_STATUS_LABELS: Record<WarehousePurchaseOrder['status'], { label: string; bg: string; color: string }> = {
  sent: { label: 'طلبية جديدة من صيدلية', bg: '#FEF3C7', color: '#92400E' },
  confirmed: { label: 'تم التأكيد وجاري التحضير', bg: '#E0F2FE', color: '#075985' },
  dispatched: { label: 'خرجت سيارة التوزيع', bg: '#CFFAFE', color: '#155E75' },
  received: { label: 'تم الاستلام في الصيدلية ✓', bg: '#D1FAE5', color: '#065F46' },
  rejected: { label: 'مرفوضة / غير متوفرة', bg: '#FEE2E2', color: '#991B1B' },
};

export default function DawayaWarehousePortal() {
  const { user, role, warehouseId } = useAuth();
  const { state, updateState } = useDawayaCommerce({ syncCloud: true });
  const canManageWarehouses = Boolean(user && (isPlatformAdminRole(role) || role === 'warehouse_owner'));
  const canViewWarehouses = Boolean(
    canManageWarehouses ||
    (user && (role === 'pharmacy_owner' || role === 'pharmacist' || role === 'chain_owner'))
  );
  const { indexItems: allDbMeds } = useDawayaDrugDatabase();

  const allWarehouses = state.warehouses || [];
  const warehouses = !isPlatformAdminRole(role) && warehouseId ? allWarehouses.filter((w) => w.id === warehouseId) : allWarehouses;
  const warehouseOrders = state.warehouseOrders || [];

  const [selectedWhId, setSelectedWhId] = useState<string>(() => warehouses[0]?.id || '');
  const activeWh: DrugWarehouse | null = useMemo(() => {
    if (warehouses.length === 0) return null;
    return warehouses.find((w) => w.id === selectedWhId) || warehouses[0];
  }, [warehouses, selectedWhId]);

  // Register new contracted warehouse form
  const [whName, setWhName] = useState('');
  const [whCity, setWhCity] = useState('');
  const [whPhone, setWhPhone] = useState('');
  const [whDiscount, setWhDiscount] = useState('22');
  const [whHours, setWhHours] = useState('4');
  const [whMinOrder, setWhMinOrder] = useState('500');

  // Add catalog item to selected warehouse
  const [medSearch, setMedSearch] = useState('');
  const [selMedId, setSelMedId] = useState('');
  const [selMedName, setSelMedName] = useState('');
  const [selMedPrice, setSelMedPrice] = useState('80');
  const [selItemDiscount, setSelItemDiscount] = useState('24');
  const [selAvailBoxes, setSelAvailBoxes] = useState('100');
  const [toast, setToast] = useState('');

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 3400);
  };

  const searchMatches = useMemo(() => {
    if (!medSearch.trim() || !Array.isArray(allDbMeds)) return [];
    return getDawayaSearchSuggestions(allDbMeds, medSearch.trim(), 8).items || [];
  }, [allDbMeds, medSearch]);

  const myOrders = useMemo(() => {
    if (!activeWh) return [];
    return warehouseOrders.filter((po) => po && po.warehouseId === activeWh.id);
  }, [warehouseOrders, activeWh]);

  const registerWarehouse = () => {
    if (!whName.trim() || !whCity.trim()) {
      notify('يرجى إدخال اسم المخزن والمدينة أولاً');
      return;
    }
    const newWh: DrugWarehouse = {
      id: `wh-${Date.now()}`,
      name: whName.trim(),
      city: whCity.trim(),
      phone: whPhone.trim(),
      defaultDiscountPct: Math.max(0, Math.min(60, Number(whDiscount) || 20)),
      deliveryHours: Math.max(1, Number(whHours) || 4),
      minOrderEgp: Math.max(0, Number(whMinOrder) || 0),
      active: true,
      catalog: [],
    };
    updateState((prev) => ({
      ...prev,
      warehouses: [newWh, ...(prev.warehouses || [])],
    }));
    setSelectedWhId(newWh.id);
    setWhName('');
    setWhCity('');
    setWhPhone('');
    notify(`تم تسجيل مخزن الأدوية "${newWh.name}" وربطه بمحرك دوايا بنجاح`);
  };

  const handleWarehouseSheetImport = async (file: File) => {
    if (!activeWh) return;
    try {
      const rows = await parseSpreadsheetFile(file);
      if (rows.length === 0) {
        notify('الملف فارغ — جرّب تحميل النموذج الجاهز.');
        return;
      }
      const dbList = Array.isArray(allDbMeds) ? allDbMeds : [];
      const newItems = rows.map((r, idx) => {
        const hit =
          (r.barcode && dbList.find((m) => String(m.b || '').trim() === r.barcode)) ||
          (r.medName ? getDawayaSearchSuggestions(dbList, r.medName, 1).items[0] : undefined);
        return {
          medId: hit?.i || `wh-med-${Date.now()}-${idx}`,
          medName: hit ? hit.a || hit.n : r.medName || r.barcode,
          publicPriceEgp: r.publicPrice > 0 ? r.publicPrice : Number(hit?.p) || 50,
          discountPct: r.discountPct > 0 ? r.discountPct : activeWh.defaultDiscountPct,
          availableBoxes: r.qty > 0 ? r.qty : 50,
        };
      });
      updateState((prev) => ({
        ...prev,
        warehouses: (prev.warehouses || []).map((w) => {
          if (w.id !== activeWh.id) return w;
          const map = new Map((w.catalog || []).map((c) => [c.medId, c]));
          newItems.forEach((it) => map.set(it.medId, it));
          return { ...w, catalog: Array.from(map.values()) };
        }),
      }));
      notify(`تم فك الملف واستيراد ${newItems.length} صنف بخصوماتهم إلى مخزن ${activeWh.name} بنجاح!`);
    } catch (err) {
      console.error('[DAWAYA] sheet read failed:', err);
      notify('تعذر قراءة الملف — تأكد أنه .xlsx أو .csv');
    }
  };

  const addCatalogItem = () => {
    if (!activeWh || !selMedId || !selMedName.trim()) {
      notify('اختر دواءً من الموسوعة لإضافته لقائمة المخزن');
      return;
    }
    const entry = {
      medId: selMedId,
      medName: selMedName.trim(),
      publicPriceEgp: Math.max(1, Number(selMedPrice) || 50),
      discountPct: Math.max(0, Math.min(60, Number(selItemDiscount) || activeWh.defaultDiscountPct)),
      availableBoxes: Math.max(0, Number(selAvailBoxes) || 50),
    };
    updateState((prev) => ({
      ...prev,
      warehouses: (prev.warehouses || []).map((w) =>
        w.id === activeWh.id
          ? {
              ...w,
              catalog: [entry, ...(w.catalog || []).filter((c) => c.medId !== entry.medId)],
            }
          : w
      ),
    }));
    setMedSearch('');
    setSelMedId('');
    setSelMedName('');
    notify(`تم تحديث عرض "${entry.medName}" بخصم ${entry.discountPct}% في مخزن ${activeWh.name}`);
  };

  const updatePoStatus = (po: WarehousePurchaseOrder, nextStatus: WarehousePurchaseOrder['status']) => {
    updateState((prev) => {
      const nextInvs = { ...prev.inventories };
      const nextLedger = { ...prev.stockLedger };
      if (nextStatus === 'received' && po.status !== 'received') {
        const phInv = { ...(nextInvs[po.pharmacyId] || {}) };
        const phLed = [...(nextLedger[po.pharmacyId] || [])];
        (po.items || []).forEach((it) => {
          const cur = phInv[it.medId] || { shelfUnits: 0, warehouseBoxes: 0, outOfStock: false };
          const addTabs = unitsToBaseTablets(prev, po.pharmacyId, it.medId, 'box', it.boxes);
          phInv[it.medId] = {
            ...cur,
            shelfUnits: (cur.shelfUnits || 0) + addTabs,
            costPrice: it.netUnitCostEgp,
            outOfStock: false,
          };
          phLed.unshift({
            id: `mv-po-${Date.now()}-${it.medId}`,
            type: 'receive',
            medName: it.medName,
            delta: `+${it.boxes} علبة (مخزن ${po.warehouseName})`,
            note: `توريد تلقائي — طلبية ${po.id} بخصم ${it.discountPct}%`,
            time: 'الآن',
          });
        });
        nextInvs[po.pharmacyId] = phInv;
        nextLedger[po.pharmacyId] = phLed;
      }
      return {
        ...prev,
        inventories: nextInvs,
        stockLedger: nextLedger,
        warehouseOrders: (prev.warehouseOrders || []).map((x) =>
          x.id === po.id ? { ...x, status: nextStatus, updatedAt: Date.now() } : x
        ),
      };
    });
    notify(`تم تحديث حالة الطلبية ${po.id} إلى: ${PO_STATUS_LABELS[nextStatus].label}`);
  };

  if (!canViewWarehouses) {
    return (
      <main className="wrap narrow" dir="rtl" style={{ paddingBlock: '36px' }}>
        <div className="card" style={{ padding: '26px', borderRadius: '18px', textAlign: 'center', display: 'grid', gap: '10px' }}>
          <div style={{ marginInline: 'auto' }}><UnslopIcon name="lock" size={28} color="#0F766E" /></div>
          <h2 style={{ margin: 0, color: '#0D1F38' }}>بوابة مخازن الأدوية مخصصة لأصحاب الصيدليات والمخازن المتعاقدة فقط</h2>
          <p className="small muted" style={{ margin: 0 }}>
            يرجى تسجيل الدخول بحساب «صاحب مخزن أدوية» معتمد من لوحة الأدمن لإدارة العروض واستقبال طلبيات الصيدليات.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="wrap" dir="rtl" style={{ paddingBlock: '20px 64px', maxWidth: '1080px', marginInline: 'auto' }}>
      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: '84px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 9999,
            background: '#0D1F38',
            color: '#FFFFFF',
            padding: '10px 18px',
            borderRadius: '12px',
            fontWeight: 800,
            fontSize: '0.84rem',
            boxShadow: '0 10px 30px rgba(0,0,0,0.28)',
          }}
        >
          {toast}
        </div>
      )}

      {/* Header */}
      <section
        style={{
          background: 'linear-gradient(135deg, #071E2E 0%, #0D3B4C 55%, #0F5E56 100%)',
          color: '#FFFFFF',
          borderRadius: '20px',
          padding: '20px',
          marginBottom: '16px',
          display: 'grid',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
          <div>
            <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#6EE7B7' }}>
              DAWAYA CORE • بوابة مخازن الأدوية والموردين (B2B)
            </div>
            <h1 style={{ margin: '4px 0', fontSize: '1.35rem', fontWeight: 900 }}>
              ربط مخازن الأدوية مباشرة مع الصيدليات ومحرك النواقص
            </h1>
            <p style={{ margin: 0, fontSize: '0.82rem', color: '#CBD5E1' }}>
              سجّل مخزنك وعروض الخصم؛ وعند أي عجز في أي صيدلية قريبة، يرشّح محرك دوايا مخزنك تلقائياً ويستقبل طلبيات التوريد لحظياً.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <div style={{ background: 'rgba(255,255,255,0.12)', borderRadius: '12px', padding: '10px 14px', textAlign: 'center' }}>
              <div style={{ fontSize: '1.2rem', fontWeight: 900, color: '#34D399' }}>{warehouses.length}</div>
              <div style={{ fontSize: '0.72rem', color: '#E2E8F0' }}>مخازن متعاقدة</div>
            </div>
            <div style={{ background: 'rgba(255,255,255,0.12)', borderRadius: '12px', padding: '10px 14px', textAlign: 'center' }}>
              <div style={{ fontSize: '1.2rem', fontWeight: 900, color: '#FCD34D' }}>{warehouseOrders.length}</div>
              <div style={{ fontSize: '0.72rem', color: '#E2E8F0' }}>طلبيات صيدليات</div>
            </div>
          </div>
        </div>
      </section>

      {/* Register New Contracted Drug Warehouse */}
      {canManageWarehouses && <section className="card" style={{ padding: '16px', borderRadius: '16px', marginBottom: '16px', display: 'grid', gap: '10px' }}>
        <strong style={{ fontSize: '0.95rem', color: '#0D1F38' }}>➕ تسجيل مخزن أدوية متعاقد جديد</strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '10px' }}>
          <label style={{ display: 'grid', gap: '4px', fontSize: '0.76rem', fontWeight: 800, color: '#334155' }}>
            <span>اسم مخزن الأدوية</span>
            <input type="text" value={whName} onChange={(e) => setWhName(e.target.value)} placeholder="أدخل اسم مخزن الأدوية" style={{ border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '8px 10px', fontSize: '0.82rem', width: '100%' }} />
          </label>
          <label style={{ display: 'grid', gap: '4px', fontSize: '0.76rem', fontWeight: 800, color: '#334155' }}>
            <span>المحافظة / المدينة</span>
            <input type="text" value={whCity} onChange={(e) => setWhCity(e.target.value)} placeholder="أدخل المحافظة أو المدينة" style={{ border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '8px 10px', fontSize: '0.82rem', width: '100%' }} />
          </label>
          <label style={{ display: 'grid', gap: '4px', fontSize: '0.76rem', fontWeight: 800, color: '#334155' }}>
            <span>رقم تواصل المخزن</span>
            <input type="tel" dir="ltr" value={whPhone} onChange={(e) => setWhPhone(e.target.value)} placeholder="أدخل رقم التواصل" style={{ border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '8px 10px', fontSize: '0.82rem', width: '100%' }} />
          </label>
          <label style={{ display: 'grid', gap: '4px', fontSize: '0.76rem', fontWeight: 800, color: '#334155' }}>
            <span>نسبة الخصم الافتراضية (%)</span>
            <input type="number" min={0} max={60} value={whDiscount} onChange={(e) => setWhDiscount(e.target.value)} style={{ border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '8px 10px', fontSize: '0.82rem', width: '100%' }} />
          </label>
          <label style={{ display: 'grid', gap: '4px', fontSize: '0.76rem', fontWeight: 800, color: '#334155' }}>
            <span>سرعة التوصيل (بالساعات)</span>
            <input type="number" min={1} value={whHours} onChange={(e) => setWhHours(e.target.value)} style={{ border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '8px 10px', fontSize: '0.82rem', width: '100%' }} />
          </label>
          <label style={{ display: 'grid', gap: '4px', fontSize: '0.76rem', fontWeight: 800, color: '#334155' }}>
            <span>الحد الأدنى للطلبية (ج.م)</span>
            <input type="number" min={0} value={whMinOrder} onChange={(e) => setWhMinOrder(e.target.value)} style={{ border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '8px 10px', fontSize: '0.82rem', width: '100%' }} />
          </label>
        </div>
        <button
          type="button"
          onClick={registerWarehouse}
          style={{ background: '#138866', color: '#FFFFFF', border: 'none', borderRadius: '10px', padding: '9px 18px', fontWeight: 800, fontSize: '0.84rem', cursor: 'pointer', width: 'fit-content' }}
        >
          تفعيل المخزن وربطه بمحرك دوايا ✓
        </button>
      </section>}

      {warehouses.length === 0 ? (
        <div className="card" style={{ padding: '26px', borderRadius: '16px', textAlign: 'center', color: '#64748B', fontWeight: 700 }}>
          لا توجد مخازن أدوية مسجلة بعد — سجّل أول مخزن متعاقد من النموذج أعلاه ليبدأ محرك قرارات الصيدليات في مطابقة العروض والخصومات تلقائياً.
        </div>
      ) : (
        <div style={{ display: 'grid', gap: '16px' }}>
          {/* Warehouse selector pills */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {warehouses.map((w) => (
              <div key={w.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <button
                type="button"
                onClick={() => setSelectedWhId(w.id)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '12px',
                  border: activeWh?.id === w.id ? '2px solid #138866' : '1px solid #CBD5E1',
                  background: activeWh?.id === w.id ? '#ECFDF5' : '#FFFFFF',
                  color: '#0D1F38',
                  fontWeight: 800,
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                }}
              >
                🏢 {w.name} ({w.city}) — خصم {w.defaultDiscountPct}% • توصيل {w.deliveryHours}س
              </button>
              {canManageWarehouses && (
                <button
                  type="button"
                  title="حذف المخزن"
                  onClick={() => {
                    updateState((prev) => ({
                      ...prev,
                      warehouses: (prev.warehouses || []).filter((x) => x.id !== w.id),
                    }));
                    notify(`تم حذف المخزن "${w.name}"`);
                  }}
                  style={{ background: '#FEF2F2', color: '#B91C1C', border: '1px solid #FECACA', borderRadius: '10px', padding: '6px 10px', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}
                >
                  حذف 🗑
                </button>
              )}
              </div>
            ))}
          </div>

          {activeWh && (
            <>
              {/* Warehouse Catalog Editor */}
              <section className="card" style={{ padding: '16px', borderRadius: '16px', display: 'grid', gap: '10px' }}>
                <strong style={{ fontSize: '0.92rem', color: '#0D1F38' }}>
                  📦 كتالوج أصناف وعروض خصم: {activeWh.name}
                </strong>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                  <label style={{ background: '#138866', color: '#FFFFFF', borderRadius: '9px', padding: '7px 12px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}>
                    <span>📂 استيراد كتالوج المخزن (Excel / CSV)</span>
                    <input
                      type="file"
                      accept=".xlsx,.csv,.tsv,.txt"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleWarehouseSheetImport(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => downloadPharmacyStockTemplateCsv('warehouse')}
                    style={{ background: '#F1F5F9', color: '#0D1F38', border: '1px solid #CBD5E1', borderRadius: '9px', padding: '7px 12px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}
                  >
                    ⬇ تحميل نموذج كتالوج المخزن
                  </button>
                </div>
                <strong style={{ display: 'none' }}>
                </strong>
                <input
                  type="text"
                  value={medSearch}
                  onChange={(e) => setMedSearch(e.target.value)}
                  placeholder="ابحث في موسوعة دوايا (26,597 دواء) لإضافة عرض خصم خاص..."
                  style={{ width: '100%', border: '1.5px solid #CBD5E1', borderRadius: '10px', padding: '8px 12px', fontSize: '0.82rem' }}
                />
                {searchMatches.length > 0 && (
                  <div style={{ background: '#F8FAFC', border: '1px solid #CBD5E1', borderRadius: '10px', padding: '4px', display: 'grid', gap: '4px' }}>
                    {searchMatches.map((m) => (
                      <button
                        key={m.i}
                        type="button"
                        onClick={() => {
                          setSelMedId(m.i);
                          setSelMedName(m.a || m.n);
                          setSelMedPrice(String(m.p || 50));
                          setMedSearch('');
                        }}
                        style={{ textAlign: 'right', border: 'none', background: '#FFFFFF', padding: '6px 10px', borderRadius: '8px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 700 }}
                      >
                        {m.a || m.n} — <span style={{ color: '#0097A7' }}>{m.p || '—'} ج.م</span>
                      </button>
                    ))}
                  </div>
                )}
                {selMedId && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px', alignItems: 'center', background: '#ECFDF5', padding: '10px', borderRadius: '10px' }}>
                    <strong style={{ fontSize: '0.82rem', color: '#065F46' }}>{selMedName}</strong>
                    <input type="number" value={selMedPrice} onChange={(e) => setSelMedPrice(e.target.value)} placeholder="سعر الجمهور" style={{ border: '1px solid #A7F3D0', borderRadius: '8px', padding: '6px 8px', fontSize: '0.8rem' }} />
                    <input type="number" value={selItemDiscount} onChange={(e) => setSelItemDiscount(e.target.value)} placeholder="الخصم %" style={{ border: '1px solid #A7F3D0', borderRadius: '8px', padding: '6px 8px', fontSize: '0.8rem' }} />
                    <input type="number" value={selAvailBoxes} onChange={(e) => setSelAvailBoxes(e.target.value)} placeholder="الكمية المتاحة" style={{ border: '1px solid #A7F3D0', borderRadius: '8px', padding: '6px 8px', fontSize: '0.8rem' }} />
                    <button type="button" onClick={addCatalogItem} style={{ background: '#138866', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '7px 12px', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}>
                      حفظ الصنف
                    </button>
                  </div>
                )}

                {(activeWh.catalog || []).length > 0 && (
                  <div style={{ display: 'grid', gap: '6px' }}>
                    {activeWh.catalog.map((c) => (
                      <div key={c.medId} style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', padding: '8px 10px', background: '#F8FAFC', borderRadius: '10px', border: '1px solid #E2E8F0', fontSize: '0.8rem' }}>
                        <strong>{c.medName}</strong>
                        <span style={{ color: '#065F46', fontWeight: 800 }}>
                          جمهور: {c.publicPriceEgp} ج.م • خصم {c.discountPct}% • متاح {c.availableBoxes} علبة
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Incoming Pharmacy Purchase Orders */}
              <section className="card" style={{ padding: '16px', borderRadius: '16px', display: 'grid', gap: '10px' }}>
                <strong style={{ fontSize: '0.94rem', color: '#0D1F38' }}>
                  🚚 طلبيات النواقص الواردة من الصيدليات ({myOrders.length})
                </strong>
                {myOrders.length === 0 ? (
                  <div style={{ padding: '16px', textAlign: 'center', color: '#64748B', fontSize: '0.82rem', fontWeight: 700 }}>
                    لا توجد طلبيات توريد واردة لهذا المخزن بعد.
                  </div>
                ) : (
                  myOrders.map((po) => {
                    const st = PO_STATUS_LABELS[po.status] || PO_STATUS_LABELS.sent;
                    return (
                      <div key={po.id} style={{ border: '1px solid #E2E8F0', borderRadius: '12px', padding: '12px', display: 'grid', gap: '8px', background: '#FFFFFF' }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                          <div>
                            <strong style={{ color: '#0D1F38' }}>{po.pharmacyName}</strong>
                            <span style={{ fontSize: '0.75rem', color: '#64748B', marginInlineStart: '6px' }}>({po.id})</span>
                            <div style={{ fontSize: '0.8rem', color: '#0097A7', fontWeight: 800 }}>الصافي: {po.totalNetEgp} ج.م</div>
                          </div>
                          <span style={{ padding: '4px 10px', borderRadius: '8px', fontSize: '0.74rem', fontWeight: 800, background: st.bg, color: st.color }}>
                            {st.label}
                          </span>
                        </div>
                        <div style={{ display: 'grid', gap: '4px' }}>
                          {(po.items || []).map((it, idx) => (
                            <div key={idx} style={{ fontSize: '0.78rem', background: '#F8FAFC', padding: '6px 10px', borderRadius: '8px' }}>
                              {it.medName} — <strong>{it.boxes} علبة</strong> (خصم {it.discountPct}% • صافي {it.netUnitCostEgp} ج.م/علبة)
                            </div>
                          ))}
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                          {po.status === 'sent' && (
                            <>
                              <button type="button" onClick={() => updatePoStatus(po, 'confirmed')} style={{ background: '#0284C7', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '7px 12px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}>
                                تأكيد الطلبية
                              </button>
                              <button type="button" onClick={() => updatePoStatus(po, 'rejected')} style={{ background: '#FEF2F2', color: '#B91C1C', border: '1px solid #FCA5A5', borderRadius: '8px', padding: '7px 12px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}>
                                اعتذار
                              </button>
                            </>
                          )}
                          {po.status === 'confirmed' && (
                            <button type="button" onClick={() => updatePoStatus(po, 'dispatched')} style={{ background: '#0E7490', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '7px 12px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}>
                              خرجت سيارة التوزيع 🚚
                            </button>
                          )}
                          {(po.status === 'confirmed' || po.status === 'dispatched') && (
                            <button type="button" onClick={() => updatePoStatus(po, 'received')} style={{ background: '#138866', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '7px 12px', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer' }}>
                              تأكيد التسليم وإضافة لمخزون الصيدلية ✓
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </section>
            </>
          )}
        </div>
      )}
    </main>
  );
}
