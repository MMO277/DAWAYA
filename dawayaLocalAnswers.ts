/**
 * Answers the assistant can give from the site's own data, without spending an AI call.
 *
 * The rule is deliberately strict: answer locally only when the question is about this
 * app and the data actually holds the answer. Anything medical, anything about a drug's
 * effect, anything with no confident match falls through to the AI exactly as before.
 */

export interface LocalAnswerContext {
  orders: Array<{ id: string; status: string; pharmacyName?: string; collectedCash?: number; total?: number }>;
  pharmacies: Array<{ id: string; name: string; city: string; deliveryFee: number }>;
  cataloguePrice?: (query: string) => { name: string; price: number | null } | null;
}

export interface LocalAnswer {
  text: string;
  intent: string;
}

const ORDER_STATUS_AR: Record<string, string> = {
  pending: 'لسه بانتظار رد الصيدلية',
  seen: 'الصيدلية شافتها',
  awaiting_customer: 'الصيدلية جهّزت المتوفر ومحتاجة موافقتك',
  ready: 'جاهز ومستني الخروج من الصيدلية',
  partial_ready: 'جاهز بالمتوفر بعد موافقتك',
  picked_up: 'خرج من الصيدلية ومع المندوب',
  delivered: 'اتسلّم وخلص',
  partial_return: 'اتسلّم مع مرتجع',
  returned: 'رجع بالكامل للصيدلية',
  rejected: 'الصيدلية اعتذرت عنه',
  customer_declined: 'انت رفضته',
  cancelled: 'ملغي',
};

/** Things the app can explain about itself, matched on clear phrasing only. */
const HOW_TO: Array<{ test: RegExp; text: string }> = [
  {
    test: /(ألغي|الغي|إلغاء)\s+(ال)?طلب|how do i cancel/i,
    text: 'تلغي الطلب من «طلباتي» طالما لسه بانتظار رد الصيدلية: زرار «إلغاء الطلب» تحت الأصناف، وبعدها الطلب بيتقفل ويدخل الأرشيف بعلامة «ملغي». بعد ما الصيدلية توافق مبقاش ينفع تلغيه من عندك.',
  },
  {
    test: /(الفاتورة|فاتوره|إيصال|ايصال)|receipt/i,
    text: 'الفاتورة بتظهر بعد التسليم: افتح «طلباتي» ← الطلب ← «تحميل الفاتورة»، وهتنزل على جهازك فيها الأصناف وأسعارها والإجمالي المدفوع كاش.',
  },
  {
    test: /(تقييم|أقيّم|اقيم|نجوم)|rating/i,
    text: 'بعد التسليم بيظهر صف نجوم تحت الطلب في «طلباتي». دوس على عدد النجوم مرة واحدة، والتقييم بيظهر في تقارير الصيدلية.',
  },
  {
    test: /(إشعارات|اشعارات|تنبيهات)|notifications?/i,
    text: 'التنبيهات بتيجي في جرس تحت على الشمال جوه الموقع، وبتظهر لوحدها لو الطلب محتاج موافقتك. لو عايز تنبيهات المتصفح كمان، دوس «فعّل تنبيهات المتصفح» جوه الجرس — ولو رفضتها، الجرس بيفضل شغال جوه الموقع.',
  },
  {
    test: /(المندوب|التوصيل|مين جاي)|courier|delivery/i,
    text: 'بعد ما الطلب يخرج من الصيدلية بتشوف اسم المندوب ورقمه في «طلباتي» وتقدر تكلمه بضغطة. لو الصيدلية هي اللي بتوصّل، مكتوب «التوصيل: الصيدلية».',
  },
  {
    test: /(أطلب تاني|اطلب تاني|إعادة الطلب|اعادة الطلب)|reorder/i,
    text: '«اطلب تاني» تحت أي طلب اتسلّم بيرجّع أصنافه للسلة بأسعار النهاردة، مش أسعار الطلب القديم، وتقدر تعدّل قبل ما تأكد.',
  },
  {
    test: /(أسجل|اسجل|أعمل حساب|اعمل حساب)|sign ?up|register/i,
    text: 'تسجيل الحساب من «تسجيل الدخول» فوق، وبعدها الملف الصحي بيتبني على بياناتك. لو نسيت الباسورد فيه «نسيت كلمة السر» وبيوصلك كود على إيميلك.',
  },
];

function normalise(text: string): string {
  return String(text || '')
    .replace(/[إأآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .trim();
}

function findOrderId(question: string, orders: LocalAnswerContext['orders']): string | null {
  const compact = question.replace(/\s+/g, '').toUpperCase();
  for (const order of orders || []) {
    const id = String(order.id || '').toUpperCase();
    if (id && compact.includes(id)) return order.id;
  }
  return null;
}

/**
 * Returns an answer, or null when the question is not something the site can answer
 * itself. Null means "send it to the AI".
 */
export function answerFromSiteData(question: string, ctx: LocalAnswerContext): LocalAnswer | null {
  const raw = String(question || '').trim();
  if (!raw || raw.length > 240) return null;
  const q = normalise(raw);

  // A medical question never gets a canned answer, even if it mentions the app.
  if (/(جرعه|جرعة|عرض|أعراض|اعراض|تفاعل|حامل|حمل|رضاعه|رضاعة|جانب|أضرار|اضرار|بديل|ينفع|ممنوع)/.test(q)) {
    return null;
  }

  // 1. An order this device actually knows about.
  const orderId = findOrderId(raw, ctx.orders);
  if (orderId) {
    const order = (ctx.orders || []).find((o) => o.id === orderId);
    if (order) {
      const status = ORDER_STATUS_AR[order.status] || order.status;
      const cash = Number(order.collectedCash ?? order.total ?? 0);
      return {
        intent: 'order_status',
        text: `الطلب ${order.id} من ${order.pharmacyName || 'الصيدلية'}: ${status}. الإجمالي ${cash} ج.م كاش عند الاستلام. تقدر تشوف التفاصيل في «طلباتي».`,
      };
    }
  }

  // 2. Which pharmacies are on the platform, and what delivery costs.
  if (/(صيدليات|صيدليه|صيدلية).*(فين|قائمه|قائمة|موجود|كام|التوصيل)|(كام).*(التوصيل|توصيل)/.test(q)) {
    const list = (ctx.pharmacies || []).filter((p) => p && p.name);
    if (list.length === 0) {
      return {
        intent: 'pharmacy_list',
        text: 'مفيش صيدليات شريكة مفعّلة على المنصة لحد دلوقتي. تقدر تجمّع أدويتك في العربة، وأول ما صيدلية تتفعل هتقدر تأكد الطلب منها.',
      };
    }
    const lines = list
      .slice(0, 6)
      .map((p) => `• ${p.name}${p.city ? `— ${p.city}`: ''}: توصيل ${p.deliveryFee} ج.م`);
    return { intent: 'pharmacy_list', text: `الصيدليات المتاحة دلوقتي:\n${lines.join('\n')}`};
  }

  // 3. The price the site itself shows for a medicine.
  if (/(سعر|بكام|كم سعر)/.test(q) && ctx.cataloguePrice) {
    const hit = ctx.cataloguePrice(raw);
    if (hit && hit.price) {
      return { intent: 'price', text: `السعر الاسترشادي المسجل المسجل في دليل دوايا لـ ${hit.name}: ${hit.price} ج.م. سعر الصيدلية ممكن يختلف لو فيه خصم أو عرض.`};
    }
  }

  // 4. How to do something inside the app.
  for (const entry of HOW_TO) {
    if (entry.test.test(raw) || entry.test.test(q)) return { intent: 'how_to', text: entry.text };
  }

  return null;
}
