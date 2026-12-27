import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { dawayaConfirm } from './DawayaDialogHost';
import SmartChoiceSelect from './SmartChoiceSelect';
import {
  AccountRoleSummary,
  AccountRolesError,
  AccountRolesList,
  AssignableRole,
  adminAccountRoles,
} from './accountRolesClient';

const ROLE_LABELS: Record<string, string> = {
  customer: 'مريض / عميل',
  pharmacy_owner: 'صاحب صيدلية',
  pharmacy_manager: 'مدير صيدلية',
  pharmacist: 'صيدلي',
  employee: 'موظف صيدلية',
  courier: 'عامل توصيل',
  warehouse_owner: 'صاحب مخزن',
  admin: 'أدمن دوايا',
  super_admin: 'مدير عام',
  owner: 'مالك المنصة',
  chain_owner: 'صاحب سلسلة',
  regional_manager: 'مدير إقليمي',
  reviewer: 'مراجع',
  editor: 'محرر',
  viewer: 'مشاهد',
};

const ROLE_OPTIONS: Array<{ value: AssignableRole; label: string }> = [
  { value: 'pharmacy_owner', label: 'صاحب صيدلية' },
  { value: 'pharmacy_manager', label: 'مدير صيدلية' },
  { value: 'pharmacist', label: 'صيدلي' },
  { value: 'employee', label: 'موظف صيدلية' },
  { value: 'courier', label: 'عامل توصيل' },
  { value: 'warehouse_owner', label: 'صاحب مخزن' },
  { value: 'admin', label: 'أدمن دوايا (للمالك فقط)' },
  { value: 'customer', label: 'مريض / عميل (إزالة دور الشغل)' },
];

function scopeLabel(account: AccountRoleSummary): string {
  if (account.pharmacyId)
    return account.pharmacyName || 'صيدلية مرتبطة';
  if (account.warehouseId)
    return account.warehouseName || 'مخزن مرتبط';
  return 'من غير مكان شغل';
}

export default function AccountRolesAdmin({ dark = false }: { dark?: boolean }) {
  const [data, setData] = useState<AccountRolesList | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<AccountRoleSummary | null>(null);
  const [role, setRole] = useState<AssignableRole>('pharmacy_owner');
  const [pharmacyId, setPharmacyId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [newPharmacyName, setNewPharmacyName] = useState('');
  const [newPharmacyCity, setNewPharmacyCity] = useState('');
  const [newWarehouseName, setNewWarehouseName] = useState('');
  const [newWarehouseCity, setNewWarehouseCity] = useState('');
  const [courierPhone, setCourierPhone] = useState('');
  const [courierArea, setCourierArea] = useState('');
  const [confirmTransfer, setConfirmTransfer] = useState(false);
  const [transferConflict, setTransferConflict] = useState('');

  const colors = dark
    ? {
        panel: '#241610', panel2: '#3A2113', text: '#FBF3E9', muted: '#A98A6D',
        border: '#5C3420', input: '#3A2113', accent: '#84301A', accentText: '#FFFFFF',
        soft: 'rgba(132, 48, 26, 0.16)', danger: '#FCA5A5',
      }
    : {
        panel: '#FFFFFF', panel2: '#FBF3E9', text: '#3A2113', muted: '#7A5C44',
        border: '#F9E4D8', input: '#FFFFFF', accent: '#5C3420', accentText: '#FFFFFF',
        soft: 'rgba(92, 52, 32, 0.09)', danger: '#B91C1C',
      };

  const inputStyle: React.CSSProperties = {
    width: '100%', boxSizing: 'border-box', minHeight: 44,
    border: `1.5px solid ${colors.border}`, borderRadius: 10,
    padding: '9px 12px', background: colors.input, color: colors.text,
    fontSize: '0.86rem', fontWeight: 700,
  };
  const buttonStyle: React.CSSProperties = {
    border: 'none', borderRadius: 10, padding: '10px 14px',
    background: colors.accent, color: colors.accentText,
    fontWeight: 900, fontSize: '0.84rem', cursor: 'pointer',
  };
  const ghostStyle: React.CSSProperties = {
    ...buttonStyle, background: colors.panel2, color: colors.text,
    border: `1.5px solid ${colors.border}`,
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await adminAccountRoles<AccountRolesList>({ action: 'list' });
      setData(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل الحسابات والأدوار.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Accounts arrive in bounded server pages (millions-safe); append the
  // next page in place, keeping the same list and filters.
  const loadMore = async () => {
    if (!data?.hasMoreAccounts || !data.accountsNextCursor || loadingMore) return;
    setLoadingMore(true);
    setError('');
    try {
      const page = await adminAccountRoles<AccountRolesList>({
        action: 'list', limit: 100, cursor: data.accountsNextCursor,
      });
      setData((current) => {
        if (!current) return page;
        const seen = new Set(current.accounts.map((a) => a.code || a.email));
        return {
          ...current,
          accounts: [
            ...current.accounts,
            ...page.accounts.filter((a) => !seen.has(a.code || a.email)),
          ],
          accountsNextCursor: page.accountsNextCursor,
          hasMoreAccounts: page.hasMoreAccounts,
        };
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل المزيد من الحسابات.');
    } finally {
      setLoadingMore(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.accounts || []).filter((account) => {
      if (roleFilter !== 'all' && account.role !== roleFilter) return false;
      if (statusFilter === 'active' && !account.active) return false;
      if (statusFilter === 'suspended' && account.active) return false;
      if (statusFilter === 'legacy' && !account.legacyBinding) return false;
      if (!q) return true;
      return [
        account.name, account.email, account.code, account.role,
        ROLE_LABELS[account.role] || '', account.pharmacyName,
        account.warehouseName,
      ].join(' ').toLowerCase().includes(q);
    });
  }, [data, search, roleFilter, statusFilter]);

  const lookup = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    setTransferConflict('');
    setConfirmTransfer(false);
    try {
      const result = await adminAccountRoles<{ account: AccountRoleSummary }>({
        action: 'lookup', code: code.trim(),
      });
      setPreview(result.account);
      setCode(result.account.code);
    } catch (e) {
      setPreview(null);
      setError(e instanceof Error ? e.message : 'تعذر البحث بالكود.');
    } finally {
      setBusy(false);
    }
  };

  const assign = async () => {
    if (!preview) {
      setError('ابحث بالكود الأول عشان تشوف صاحب الحساب قبل التعيين.');
      return;
    }
    const place = role === 'warehouse_owner'
      ? (warehouseId === '__new__'
          ? `مخزن جديد: ${newWarehouseName || 'من غير اسم'}`
          : data?.warehouses.find((w) => w.id === warehouseId)?.name || 'مخزن مختار')
      : ['pharmacy_owner', 'pharmacy_manager', 'pharmacist', 'employee', 'courier'].includes(role)
        ? (pharmacyId === '__new__'
            ? `صيدلية جديدة: ${newPharmacyName || 'من غير اسم'}`
            : data?.pharmacies.find((p) => p.id === pharmacyId)?.name || 'صيدلية مختارة')
        : 'من غير مكان شغل';
    const ok = await dawayaConfirm(
      `تعيين ${preview.name || preview.email || preview.code} (${preview.code}) بدور «${ROLE_LABELS[role]}» في ${place}؟`,
    );
    if (!ok) return;

    setBusy(true);
    setError('');
    setMessage('');
    try {
      const body: Record<string, unknown> = {
        action: 'assign',
        code: preview.code,
        role,
        confirm: true,
        confirmTransfer,
      };
      if (['pharmacy_owner', 'pharmacy_manager', 'pharmacist', 'employee', 'courier'].includes(role)) {
        if (pharmacyId === '__new__')
          body.newPharmacy = { name: newPharmacyName.trim(), city: newPharmacyCity.trim() };
        else body.pharmacyId = pharmacyId;
      }
      if (role === 'warehouse_owner') {
        if (warehouseId === '__new__')
          body.newWarehouse = { name: newWarehouseName.trim(), city: newWarehouseCity.trim() };
        else body.warehouseId = warehouseId;
      }
      if (role === 'courier') {
        body.courierPhone = courierPhone.trim();
        body.courierArea = courierArea.trim();
      }
      const result = await adminAccountRoles<{ account: AccountRoleSummary }>(body);
      setPreview(result.account);
      setMessage(`تم تعيين الدور: ${result.account.name || result.account.code} — ${ROLE_LABELS[result.account.role] || result.account.role} — ${scopeLabel(result.account)}.`);
      setTransferConflict('');
      setConfirmTransfer(false);
      await load();
    } catch (e) {
      if (e instanceof AccountRolesError && e.code === 'OWNER_CONFLICT') {
        setTransferConflict(e.message);
      }
      setError(e instanceof Error ? e.message : 'تعذر تعيين الدور.');
    } finally {
      setBusy(false);
    }
  };

  const changeAccount = async (
    account: AccountRoleSummary,
    action: 'set-active' | 'remove' | 'legacy-set-active' | 'legacy-remove',
  ) => {
    const label = account.name || account.email || account.code;
    const question = action === 'remove' || action === 'legacy-remove'
      ? `إزالة دور الشغل من ${label} وإرجاعه مريض/عميل؟`
      : account.active
        ? `إيقاف دور ${label} مؤقتًا؟ صلاحية الشغل هتتقطع فورًا.`
        : `تفعيل دور ${label} تاني؟`;
    if (!await dawayaConfirm(question)) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const body: Record<string, unknown> = { action };
      if (account.legacyBinding) body.email = account.email;
      else body.code = account.code;
      if (action === 'set-active' || action === 'legacy-set-active')
        body.active = !account.active;
      await adminAccountRoles(body);
      setMessage('تم تنفيذ التغيير وتسجيله في سجل الأدوار.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تنفيذ التغيير.');
    } finally {
      setBusy(false);
    }
  };

  const chooseAccount = (account: AccountRoleSummary) => {
    if (!account.code) return;
    setCode(account.code);
    setPreview(account);
    setError('');
    setMessage('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div dir="rtl" style={{ display: 'grid', gap: 16, color: colors.text }}>
      <div>
        <h2 style={{ margin: '0 0 6px', fontSize: '1.08rem' }}>الحسابات والأدوار بكود دوايا</h2>
        <p style={{ margin: 0, color: colors.muted, fontSize: '0.84rem', lineHeight: 1.7 }}>
          كل حساب له كود قصير في إعداداته. ادخل الكود، شوف صاحب الحساب ودوره الحالي،
          واختار الدور والمكان. الكود للبحث بس ومش صلاحية لوحده.
        </p>
      </div>

      {(message || error) && (
        <div role="status" style={{
          padding: '11px 14px', borderRadius: 12, fontWeight: 800,
          background: error ? 'rgba(185,28,28,0.12)' : colors.soft,
          color: error ? colors.danger : colors.text,
          border: `1px solid ${error ? colors.danger : colors.accent}`,
        }}>
          {error || message}
        </div>
      )}

      <section style={{
        background: colors.panel, border: `1px solid ${colors.border}`,
        borderRadius: 16, padding: 16, display: 'grid', gap: 12,
      }}>
        <strong>تعيين دور بالكود</strong>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 10 }}>
          <input
            dir="ltr" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="DW-ABCDE-FGHJK" style={{ ...inputStyle, textAlign: 'center', letterSpacing: 1 }}
          />
          <button type="button" disabled={busy || !code.trim()} onClick={() => void lookup()} style={buttonStyle}>
            بحث عن صاحب الكود
          </button>
        </div>

        {preview && (
          <div style={{
            background: colors.soft, border: `1px solid ${colors.accent}`,
            borderRadius: 12, padding: 12, display: 'grid', gap: 4,
          }}>
            <strong>{preview.name || 'حساب دوايا'} <span dir="ltr">({preview.code})</span></strong>
            <span style={{ color: colors.muted, fontSize: '0.84rem' }}>
              {preview.email || 'من غير إيميل ظاهر'} — الدور الحالي: {ROLE_LABELS[preview.role] || preview.role}
              {' '}— {scopeLabel(preview)} — {preview.active ? 'مفعّل' : 'موقوف'}
            </span>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 10 }}>
          <label style={{ display: 'grid', gap: 5, fontWeight: 800, fontSize: '0.82rem' }}>
            الدور
            <SmartChoiceSelect value={role} onChange={(v) => setRole(v as AssignableRole)}
              modalTitle="اختر الدور" options={ROLE_OPTIONS} />
          </label>

          {['pharmacy_owner', 'pharmacy_manager', 'pharmacist', 'employee', 'courier'].includes(role) && (
            <label style={{ display: 'grid', gap: 5, fontWeight: 800, fontSize: '0.82rem' }}>
              الصيدلية
              <SmartChoiceSelect value={pharmacyId} onChange={setPharmacyId}
                modalTitle="اختر الصيدلية" placeholder="— اختر الصيدلية —"
                options={[
                  { value: '', label: '— اختر الصيدلية —' },
                  ...(data?.pharmacies || []).map((pharmacy) => ({
                    value: pharmacy.id,
                    label: `${pharmacy.name || 'صيدلية'}${pharmacy.city ? ` (${pharmacy.city})` : ''}`,
                  })),
                  ...(role === 'pharmacy_owner'
                    ? [{ value: '__new__', label: '+ إنشاء صيدلية جديدة وربط صاحبها' }]
                    : []),
                ]} />
            </label>
          )}

          {role === 'warehouse_owner' && (
            <label style={{ display: 'grid', gap: 5, fontWeight: 800, fontSize: '0.82rem' }}>
              المخزن
              <SmartChoiceSelect value={warehouseId} onChange={setWarehouseId}
                modalTitle="اختر المخزن" placeholder="— اختر المخزن —"
                options={[
                  { value: '', label: '— اختر المخزن —' },
                  ...(data?.warehouses || []).map((warehouse) => ({
                    value: warehouse.id,
                    label: `${warehouse.name || 'مخزن'}${warehouse.city ? ` (${warehouse.city})` : ''}`,
                  })),
                  { value: '__new__', label: '+ إنشاء مخزن جديد وربط صاحبه' },
                ]} />
            </label>
          )}
        </div>

        {role === 'pharmacy_owner' && pharmacyId === '__new__' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 10 }}>
            <input value={newPharmacyName} onChange={(e) => setNewPharmacyName(e.target.value)}
              placeholder="اسم الصيدلية الجديدة" style={inputStyle} />
            <input value={newPharmacyCity} onChange={(e) => setNewPharmacyCity(e.target.value)}
              placeholder="المدينة / المنطقة" style={inputStyle} />
            <p style={{ margin: 0, color: colors.muted, fontSize: '0.82rem', lineHeight: 1.7 }}>
              هتتنشئ كصيدلية تجريبية بانتظار التفعيل ومغلقة، وصاحبها يرتبط بها تلقائيًا.
            </p>
          </div>
        )}

        {role === 'warehouse_owner' && warehouseId === '__new__' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 10 }}>
            <input value={newWarehouseName} onChange={(e) => setNewWarehouseName(e.target.value)}
              placeholder="اسم المخزن الجديد" style={inputStyle} />
            <input value={newWarehouseCity} onChange={(e) => setNewWarehouseCity(e.target.value)}
              placeholder="المدينة / المنطقة" style={inputStyle} />
            <p style={{ margin: 0, color: colors.muted, fontSize: '0.82rem', lineHeight: 1.7 }}>
              هيتنشئ كمخزن بانتظار التفعيل، وصاحبه يشوف مخزنه بس.
            </p>
          </div>
        )}

        {role === 'courier' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 10 }}>
            <input dir="ltr" value={courierPhone} onChange={(e) => setCourierPhone(e.target.value)}
              placeholder="01xxxxxxxxx" style={inputStyle} />
            <input value={courierArea} onChange={(e) => setCourierArea(e.target.value)}
              placeholder="منطقة التوصيل (اختياري)" style={inputStyle} />
          </div>
        )}

        {transferConflict && (
          <label style={{
            display: 'flex', gap: 8, alignItems: 'flex-start',
            background: 'rgba(185,28,28,0.10)', border: `1px solid ${colors.danger}`,
            borderRadius: 12, padding: 12, fontWeight: 800, fontSize: '0.84rem',
          }}>
            <input type="checkbox" checked={confirmTransfer}
              onChange={(e) => setConfirmTransfer(e.target.checked)} />
            <span>{transferConflict} أنا فاهم وموافق على نقل الملكية للحساب الجديد.</span>
          </label>
        )}

        <button type="button" disabled={busy || !preview} onClick={() => void assign()} style={buttonStyle}>
          {busy ? 'جارٍ التنفيذ...' : 'مراجعة وتأكيد تعيين الدور'}
        </button>
      </section>

      <section style={{
        background: colors.panel, border: `1px solid ${colors.border}`,
        borderRadius: 16, padding: 16, display: 'grid', gap: 12,
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <strong>كل الحسابات والأدوار ({filtered.length})</strong>
          <button type="button" disabled={loading || busy} onClick={() => void load()} style={ghostStyle}>
            تحديث القائمة
          </button>
        </div>
        {data?.pendingBackfill ? (
          <p style={{ margin: 0, color: colors.muted, fontSize: '0.82rem' }}>
            لسه فيه {data.pendingBackfill} حساب قديم بيجهز له كود في دفعات.
          </p>
        ) : null}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 10 }}>
          <input value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم أو الكود أو الإيميل أو المكان" style={inputStyle} />
          <SmartChoiceSelect value={roleFilter} onChange={setRoleFilter}
            modalTitle="فلتر الأدوار"
            options={[
              { value: 'all', label: 'كل الأدوار' },
              ...Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label })),
            ]} />
          <SmartChoiceSelect value={statusFilter} onChange={setStatusFilter}
            modalTitle="فلتر الحالات"
            options={[
              { value: 'all', label: 'كل الحالات' },
              { value: 'active', label: 'مفعّل' },
              { value: 'suspended', label: 'موقوف' },
              { value: 'legacy', label: 'ربط قديم بالإيميل' },
            ]} />
        </div>

        {loading ? <p style={{ color: colors.muted }}>بنحمّل الحسابات والأدوار...</p> :
          filtered.length === 0 ? <p style={{ color: colors.muted }}>لا توجد حسابات مطابقة.</p> : (
            <div style={{ display: 'grid', gap: 10 }}>
              {filtered.map((account) => (
                <article key={account.code || `legacy-${account.email}`} style={{
                  background: colors.panel2, border: `1px solid ${colors.border}`,
                  borderRadius: 14, padding: 13, display: 'grid', gap: 8,
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <div>
                      <strong>{account.name || account.email || account.code || 'حساب دوايا'}</strong>
                      <div style={{ color: colors.muted, fontSize: '0.82rem', marginTop: 3 }}>
                        {account.code ? <span dir="ltr">{account.code}</span> : 'ربط قديم بالإيميل'}
                        {account.email ? ` — ${account.email}` : ''}
                      </div>
                    </div>
                    <span style={{
                      alignSelf: 'start', borderRadius: 999, padding: '4px 10px',
                      background: account.active ? colors.soft : 'rgba(185,28,28,0.12)',
                      color: account.active ? colors.text : colors.danger,
                      fontSize: '0.76rem', fontWeight: 900,
                    }}>
                      {account.active ? 'مفعّل' : 'موقوف'}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.86rem' }}>
                    <strong>{ROLE_LABELS[account.role] || account.role}</strong>
                    {' — '}{scopeLabel(account)}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {account.code && (
                      <button type="button" disabled={busy} onClick={() => chooseAccount(account)} style={ghostStyle}>
                        تغيير الدور
                      </button>
                    )}
                    {account.role !== 'customer' && !['owner', 'super_admin'].includes(account.role) && (
                      <>
                        <button type="button" disabled={busy}
                          onClick={() => void changeAccount(
                            account,
                            account.legacyBinding ? 'legacy-set-active' : 'set-active',
                          )}
                          style={ghostStyle}>
                          {account.active ? 'إيقاف مؤقت' : 'تفعيل'}
                        </button>
                        <button type="button" disabled={busy}
                          onClick={() => void changeAccount(
                            account,
                            account.legacyBinding ? 'legacy-remove' : 'remove',
                          )}
                          style={{ ...ghostStyle, color: colors.danger }}>
                          إزالة الدور
                        </button>
                      </>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}

        {Boolean(data?.hasMoreAccounts) && (
          <button type="button" disabled={loadingMore} onClick={() => void loadMore()}
            style={{ ...ghostStyle, width: '100%' }}>
            {loadingMore ? 'بنحمّل...' : 'تحميل المزيد من الحسابات'}
          </button>
        )}
      </section>

      {Boolean(data?.audit?.length) && (
        <section style={{
          background: colors.panel, border: `1px solid ${colors.border}`,
          borderRadius: 16, padding: 16, display: 'grid', gap: 9,
        }}>
          <strong>آخر تغييرات الأدوار</strong>
          {data!.audit.map((entry, index) => (
            <div key={`${entry.createdAt}-${index}`} style={{
              borderTop: index ? `1px solid ${colors.border}` : 'none',
              paddingTop: index ? 8 : 0, fontSize: '0.84rem', lineHeight: 1.7,
            }}>
              {entry.targetName || entry.targetCode || 'حساب'}:
              {' '}{ROLE_LABELS[entry.previousRole] || entry.previousRole || 'من غير دور'}
              {' ← '}{ROLE_LABELS[entry.newRole] || entry.newRole || 'من غير دور'}
              {entry.actorCode ? ` — بواسطة ${entry.actorCode}` : ''}
              {entry.createdAt ? ` — ${new Date(entry.createdAt).toLocaleString('ar-EG')}` : ''}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
