import React from 'react';
import { CommerceSalesSettings } from './dawayaCommerceStore';

export default function CommerceSalesControls({ value, onChange }: { value: CommerceSalesSettings; onChange: (next: CommerceSalesSettings) => void }) {
  const set = (patch: Partial<CommerceSalesSettings>) => onChange({ ...value, ...patch });
  const inputStyle = { padding: '9px', borderRadius: '8px', border: '1px solid #475569', background: '#0B172A', color: '#FFFFFF', width: '100%'};
  return <div style={{ display: 'grid', gap: '16px'}}>
    <div style={{ padding: '15px', background: '#052E2B', color: '#A7F3D0', borderRadius: '12px'}}>الإعدادات هنا متوصّلة بالعربة وإرسال الطلب. القيم الافتراضية بتحافظ على السلوك الحالي. التعديل بيأثر على الطلبات الجديدة فقط.</div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: '16px'}}>
      <label>استقبال طلبات جديدة<input type="checkbox"checked={value.acceptingOrders} onChange={e => set({ acceptingOrders: e.target.checked })} /></label>
      <label>الدفع كاش عند الاستلام<input type="checkbox"checked={value.cashOnDeliveryEnabled} onChange={e => set({ cashOnDeliveryEnabled: e.target.checked })} /><small style={{ display: 'block', color: '#94A3B8'}}>ده مفتاح المنصة العام للكاش. كل صيدلية بتفعّل وسائلها بنفسها (كاش / فودافون كاش / إنستاباي) من إعداداتها، والتحويل بيروح لحساب الصيدلية مباشرة من غير بوابة دفع. إقفال الكاش هنا بيوقف الكاش بس، ووسائل التحويل المفعّلة عند الصيدلية تفضل شغالة.</small></label>
      <label>الحد الأدنى للأدوية بعد الخصم (ج.م)<input style={inputStyle} type="number"min="0"value={value.minimumOrderEgp} onChange={e => set({ minimumOrderEgp: Math.max(0, Number(e.target.value) || 0) })} /></label>
      <label>رسوم التوصيل<input type="checkbox"checked={value.deliveryFeeOverrideEgp !== null} onChange={e => set({ deliveryFeeOverrideEgp: e.target.checked ? 0 : null })} /> موحّدة لكل الصيدليات{value.deliveryFeeOverrideEgp !== null ? <input style={inputStyle} type="number"min="0"value={value.deliveryFeeOverrideEgp} onChange={e => set({ deliveryFeeOverrideEgp: Math.max(0, Number(e.target.value) || 0) })} /> : <small style={{ display: 'block', color: '#94A3B8'}}>كل صيدلية برسومها المحفوظة. التوحيد مش بيمسحها.</small>}</label>
    </div>
    <label>رسالة العميل عند مراجعة الطلب<textarea style={inputStyle} maxLength={300} value={value.checkoutNotice} onChange={e => set({ checkoutNotice: e.target.value })} /><small style={{ color: '#94A3B8'}}>بتظهر في العربة لكل العملاء، من غير تعديل نصوص الحالات أو السجل القديم.</small></label>
    <div style={{ padding: '14px', border: '1px solid #475569', borderRadius: '12px', lineHeight: 1.8 }}>
      <strong>المتوصّل بالفعل</strong><div>التسعير الموحّد، رسوم التوصيل، الحد الأدنى، إيقاف الطلبات، الكاش ورسالة العربة. الخصومات والكوبونات وصلاحيات الصيدليات ومفاتيح الأقسام موجودة في تبويبات اللوحة.</div>
      <strong style={{ color: '#FCD34D'}}>لسه محتاج تنفيذ وربط، مش إعدادات شغالة</strong><div>العمولة والتسويات، مواعيد العمل، نطاق التوصيل، بوابات الدفع الإلكتروني بالكارت، تحرير مسار الحالات، وكل نصوص وأرقام الموقع. مش هنظهر زرار على إنه شغال من غير ما يتوصل بالسلوك الحقيقي.</div>
    </div>
  </div>;
}
