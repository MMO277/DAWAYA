/**
 * DAWAYA Local Assistant Smart Command & Navigation Router (`assistantCommandRouter.ts`)
 *
 * Intercepts natural Egyptian Arabic & English app-control requests (change language,
 * toggle dark/light theme, open account/password settings, cart, Rx radar, pediatric
 * dose calculator, interactions, pharmacy portal, etc.) with ZERO AI API cost and
 * ZERO Firebase reads!
 */

import { Lang } from './i18n';

export interface AssistantCommandContext {
  lang: Lang;
  setLang: (l: Lang) => void;
  dark: boolean;
  toggleTheme: () => void;
  navigate: (to: string) => void;
  closeWidget?: () => void;
}

export interface AssistantCommandResult {
  handled: boolean;
  replyText: string;
}

export function tryExecuteAssistantCommand(
  rawText: string,
  ctx: AssistantCommandContext
): AssistantCommandResult {
  const q = String(rawText || '').trim().toLowerCase();
  if (!q || q.length > 140) return { handled: false, replyText: '' };

  const isAr = ctx.lang === 'ar';

  // 1. Language Switching
  if (
    /(اغير اللغ|تغيير اللغ|غير اللغ|حول.*انجليزي|خليه.*انجليزي|اللغة الانجليز|change lang|switch.*english|to english|speak english)/i.test(q)
  ) {
    const target: Lang = /(عربي|العربية|arabic)/i.test(q)
      ? 'ar'
      : /(فرنسي|french|français)/i.test(q)
      ? 'fr'
      : /(اسباني|spanish|español)/i.test(q)
      ? 'es'
      : /(انجليزي|english|إنجليزي)/i.test(q)
      ? 'en'
      : ctx.lang === 'ar'
      ? 'en'
      : 'ar';
    ctx.setLang(target);
    return {
      handled: true,
      replyText:
        target === 'ar'
          ? 'تم تحويل لغة التطبيق إلى العربية فوراً ✓ (ويمكنك تغييرها في أي وقت من صفحة «حسابي»).'
          : target === 'en'
          ? 'Language switched to English immediately ✓ (you can also manage it anytime in My Account).'
          : `تم تحويل لغة التطبيق إلى (${target.toUpperCase()}) بنجاح ✓`,
    };
  }

  if (/(حول.*عربي|خليه.*عربي|اللغة العربية|switch.*arabic|to arabic)/i.test(q)) {
    ctx.setLang('ar');
    return {
      handled: true,
      replyText: 'تم تحويل لغة التطبيق إلى العربية فوراً ✓',
    };
  }

  // 2. Dark / Light Theme Switching
  if (/(الوضع الليلي|الوضع الداكن|الوضع الغامق|دارك مود|dark mode)/i.test(q)) {
    if (!ctx.dark) ctx.toggleTheme();
    return {
      handled: true,
      replyText: isAr ? 'تم تفعيل الوضع الداكن (الليلي) فوراً 🌙' : 'Dark mode enabled immediately 🌙',
    };
  }
  if (/(الوضع الفاتح|الوضع النهاري|لايت مود|light mode)/i.test(q)) {
    if (ctx.dark) ctx.toggleTheme();
    return {
      handled: true,
      replyText: isAr ? 'تم تفعيل الوضع الفاتح (النهاري) فوراً ☀️' : 'Light mode enabled immediately ☀️',
    };
  }
  if (/(غير المظهر|تغيير المظهر|غير الثيم|toggle theme|change theme)/i.test(q)) {
    ctx.toggleTheme();
    return {
      handled: true,
      replyText: isAr ? 'تم تبديل مظهر التطبيق فوراً ✓' : 'App theme toggled immediately ✓',
    };
  }

  // 3. Direct Navigation Routes (only when user explicitly asks to open / go / change settings)
  const navIntent = /(افتح|وديني|ودّيني|روح|اذهب|عايز|اريد|أريد|فين|وين|اغير|تغيير|تعديل|اعرض|شوف|open|go to|take me|show|change|my )/i.test(q);
  if (!navIntent) return { handled: false, replyText: '' };

  const routes: Array<{ pattern: RegExp; to: string; ar: string; en: string }> = [
    {
      pattern: /(حسابي|الباسورد|كلمة المرور|كلمة السر|الملف الشخصي|الاعدادات|الإعدادات|تسجيل الخروج|account|password|profile|settings)/i,
      to: '/account',
      ar: 'تم نقلك مباشرة إلى صفحة «حسابي» لتعديل بياناتك أو تغيير كلمة المرور والإعدادات ✓',
      en: 'Opened My Account so you can update your profile, password, and settings ✓',
    },
    {
      pattern: /(العربة|العربه|السلة|السله|طلباتي|اطلب دواء|اطلب دوا|ميزانية الروشتة|ميزانيه الروشته|cart|my orders|order medicine|budget)/i,
      to: '/cart',
      ar: 'تم نقلك مباشرة إلى «العربة والطلبات» (وفيها محسّن ميزانية الروشتة وطلباتك) ✓',
      en: 'Opened Cart & Orders (including the Prescription Budget Optimizer) ✓',
    },
    {
      pattern: /(رادار الروشتة|رادار الروشته|قراءة روشتة|تصوير روشتة|rx radar|prescription radar)/i,
      to: '/prescription-radar',
      ar: 'تم نقلك مباشرة إلى «رادار الروشتة» ✓',
      en: 'Opened Prescription Radar ✓',
    },
    {
      pattern: /(حاسبة الجرعات|جرعات الأطفال|جرعات الاطفال|شراب السخونية|pediatric|dose calculator)/i,
      to: '/pediatric-helper',
      ar: 'تم نقلك مباشرة إلى «حاسبة جرعات شراب الأطفال» ✓',
      en: 'Opened Pediatric Syrup Dose Calculator ✓',
    },
    {
      pattern: /(التفاعلات|تداخلات|فاحص التفاعلات|interactions)/i,
      to: '/interactions',
      ar: 'تم نقلك مباشرة إلى «فاحص التفاعلات الدوائية» ✓',
      en: 'Opened Drug Interactions Checker ✓',
    },
    {
      pattern: /(الحساسية|حساسية الدواء|allergy)/i,
      to: '/allergy-checker',
      ar: 'تم نقلك مباشرة إلى «فاحص الحساسية الدوائية» ✓',
      en: 'Opened Drug Allergy Checker ✓',
    },
    {
      pattern: /(الرعاية العائلية|رعاية العائلة|family care)/i,
      to: '/family-care',
      ar: 'تم نقلك مباشرة إلى «الرعاية العائلية» ✓',
      en: 'Opened Family Care ✓',
    },
    {
      pattern: /(لوحة المريض|مواعيد الدواء|patient dashboard)/i,
      to: '/patient-dashboard',
      ar: 'تم نقلك مباشرة إلى «لوحة المريض» ✓',
      en: 'Opened Patient Dashboard ✓',
    },
    {
      pattern: /(دليل الأدوية|دليل الادوية|موسوعة الأدوية|ابحث عن دواء|medicines|drug directory)/i,
      to: '/medicines',
      ar: 'تم نقلك مباشرة إلى «دليل الأدوية الشامل» ✓',
      en: 'Opened Medicines Directory ✓',
    },
    {
      pattern: /(وضع الصيدلية|بوابة الصيدلية|بوابة الصيدلي|pharmacy portal)/i,
      to: '/pharmacy-portal',
      ar: 'تم نقلك مباشرة إلى «وضع الصيدلية» ✓',
      en: 'Opened Pharmacy Portal ✓',
    },
    {
      pattern: /(وضع المندوب|بوابة المندوب|courier)/i,
      to: '/courier',
      ar: 'تم نقلك مباشرة إلى «وضع المندوب» ✓',
      en: 'Opened Courier Portal ✓',
    },
    {
      pattern: /(مخازن الأدوية|مخازن الادوية|بوابة المخزن|warehouse)/i,
      to: '/warehouse-portal',
      ar: 'تم نقلك مباشرة إلى «بوابة مخازن الأدوية» ✓',
      en: 'Opened Drug Warehouse Portal ✓',
    },
    {
      pattern: /(الصفحة الرئيسية|الرئيسية|home page|go home)/i,
      to: '/',
      ar: 'تم نقلك إلى الصفحة الرئيسية ✓',
      en: 'Navigated to Home ✓',
    },
  ];

  for (const r of routes) {
    if (r.pattern.test(q)) {
      ctx.navigate(r.to);
      if (ctx.closeWidget) ctx.closeWidget();
      return {
        handled: true,
        replyText: isAr ? r.ar : r.en,
      };
    }
  }

  return { handled: false, replyText: '' };
}
