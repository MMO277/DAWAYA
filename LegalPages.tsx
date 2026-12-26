import { useEffect, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { useLang } from './i18n';
import { tr } from './types';
import Icon from './Icon';

type Section = { h: [string, string]; p: [string, string][] };

const SUPPORT = 'support@dawaya.online';

const TERMS: Section[] = [
  {
    h: ['ما هي دوايا', 'What DAWAYA is'],
    p: [
      [
        'دوايا منصة معلومات صحية ودوائية عن السوق المصري: أسعار الأدوية، البدائل، التداخلات، الحساسية، جرعات الأطفال، والروشتات. دوايا ليست عيادة ولا صيدلية ولا مقدّم رعاية صحية، ولا تصدر تشخيصًا أو وصفة، ولا تُغني عن الطبيب أو الصيدلي.',
        'DAWAYA is a health and medicine information platform for the Egyptian market: medicine prices, alternatives, interactions, allergies, children\'s doses and prescriptions. DAWAYA is not a clinic, a pharmacy or a healthcare provider. It does not give a diagnosis or a prescription, and it does not replace your doctor or pharmacist.',
      ],
    ],
  },
  {
    h: ['الأسعار والمعلومات', 'Prices and information'],
    p: [
      [
        'الأسعار المذكورة تقديرية ومجمّعة من مصادر متاحة للجمهور، وقد تختلف عن السعر الفعلي في الصيدلية. ما يظهر في دوايا للاسترشاد فقط وليس عرضًا للبيع، والمرجع النهائي هو الصيدلية والسعر المطبوع على العلبة.',
        'Prices shown are estimates collected from publicly available sources and may differ from the actual price at the pharmacy. What appears in DAWAYA is guidance only, not an offer for sale; the reference is the pharmacy and the price printed on the pack.',
      ],
    ],
  },
  {
    h: ['الحساب', 'Your account'],
    p: [
      [
        'استخدام دوايا لا يحتاج حسابًا في معظم الشاشات؛ البيانات تُخزَّن على جهازك. لو أنشأت حسابًا فأنت مسؤول عن سرية بيانات الدخول وعن صحة ما تدخله. روابط العائلة تتطلب موافقة الشخص الذي تضيفه.',
        'Most of DAWAYA works without an account, and data stays on your device. If you create an account you are responsible for keeping your sign-in details private and for the accuracy of what you enter. Family links need the agreement of the person you add.',
      ],
    ],
  },
  {
    h: ['المحتوى الذي ترفعه', 'Content you upload'],
    p: [
      [
        'الملفات والصور والروشتات التي ترفعها ملكك. أنت تمنح دوايا إذنًا بتخزينها ومعالجتها فقط لتشغيل الميزات التي استخدمتها (قراءة الروشتة، التذكيرات، الملف الصحي). لا ترفع ما لا تملك حق رفعه.',
        'The files, images and prescriptions you upload are yours. You give DAWAYA permission to store and process them only to run the features you used: reading a prescription, reminders, your health profile. Do not upload anything you have no right to upload.',
      ],
    ],
  },
  {
    h: ['الاستخدام المقبول', 'Acceptable use'],
    p: [
      [
        'ممنوع استخدام دوايا في أي غرض غير قانوني، أو محاولة الوصول لبيانات مستخدم آخر، أو تعطيل الخدمة، أو سحب البيانات آليًا بشكل مكثف.',
        'You may not use DAWAYA for any unlawful purpose, to try to reach another user\'s data, to disrupt the service, or to pull data automatically at scale.',
      ],
    ],
  },
  {
    h: ['الخدمات الخارجية', 'Third-party services'],
    p: [
      [
        'دوايا تعمل على خدمات Google Firebase (قاعدة بيانات، تخزين ملفات، تسجيل دخول) وعلى واجهات ذكاء اصطناعي خارجية مثل Google Gemini وGroq لتوليد إجابات المساعد وقراءة ما تختار رفعه. تعطُّل هذه الخدمات قد يوقف جزءًا من المنصة.',
        'DAWAYA runs on Google Firebase services (database, file storage, sign-in) and on external AI APIs such as Google Gemini and Groq to generate assistant answers and read what you choose to upload. An outage of those services can stop part of the platform.',
      ],
    ],
  },
  {
    h: ['حدود المسؤولية', 'Limits of responsibility'],
    p: [
      [
        'المنصة مقدَّمة كما هي. لا نضمن دقة كل سعر أو معلومة دوائية، ولا نتحمل مسؤولية قرار علاجي اتُّخذ دون استشارة مختص. في الطوارئ اتصل بالإسعاف 123 أو توجه لأقرب طوارئ.',
        'The platform is provided as it is. We do not guarantee the accuracy of every price or medicine detail, and we are not responsible for a treatment decision taken without a professional consultation. In an emergency call 123 or go to the nearest emergency department.',
      ],
    ],
  },
  {
    h: ['تغييرات الشروط', 'Changes to these terms'],
    p: [
      [
        'قد تتغير هذه الشروط مع تطور المنصة، وسيظهر تاريخ آخر تحديث في أعلى الصفحة. استمرار استخدامك بعد التحديث يعني قبولك له.',
        'These terms may change as the platform develops, and the date of the last update appears at the top of the page. Continuing to use DAWAYA after an update means you accept it.',
      ],
    ],
  },
  {
    h: ['القانون الواجب التطبيق', 'Governing law'],
    p: [['قوانين جمهورية مصر العربية.', 'The laws of the Arab Republic of Egypt.']],
  },
];

const PRIVACY: Section[] = [
  {
    h: ['ما نجمعه', 'What we collect'],
    p: [
      [
        'بيانات الحساب: البريد الإلكتروني والاسم وصورة الحساب لو سجّلت الدخول بحساب Google. بيانات الملف الصحي التي تدخلها بنفسك: المحافظة والمدينة، السن أو الوزن إن أدخلتهما، أدويتك، حساسيتك، تذكيرات الجرعات، وأفراد العائلة الذين تربطهم. الملفات التي ترفعها: صور الروشتات وتقارير التحاليل والنشرات الطبية. بيانات الطلبات والسلة لو استخدمت المتجر. تقدّمك في الألعاب والاختبارات داخل المنصة. رمز الإشعارات على الجهاز لو فعّلت التنبيهات.',
        'Account details: your email, name and profile picture if you sign in with Google. The health profile you enter yourself: governorate and city, age or weight if you enter them, your medicines, your allergies, dose reminders and the family members you link. The files you upload: prescription photos, lab reports and medicine leaflets. Cart and order details if you use the shop. Your progress in the games and quizzes inside the platform. A device notification token if you turn alerts on.',
      ],
    ],
  },
  {
    h: ['ما لا نجمعه', 'What we do not collect'],
    p: [
      [
        'لا نستخدم أدوات تحليل سلوك أو تتبّع إعلاني داخل التطبيق، ولا نبيع بياناتك، ولا نشاركها مع معلنين. مزوّدو الاستضافة (Google Firebase، وCloudflare لصفحات الويب) يحتفظون بسجلات طلبات تقنية اعتيادية.',
        'We use no behavioural analytics or advertising trackers inside the app, we do not sell your data and we do not share it with advertisers. Our hosting providers (Google Firebase, and Cloudflare for the web pages) keep ordinary technical request logs.',
      ],
    ],
  },
  {
    h: ['أين تُخزَّن', 'Where it is stored'],
    p: [
      [
        'على Google Firebase: قاعدة بيانات Firestore ومساحة تخزين الملفات Storage، وسيرفراتها خارج مصر (مناطق Google). بعض البيانات تبقى على جهازك فقط لو استخدمت المنصة بدون حساب.',
        'In Google Firebase: the Firestore database and Storage file space, on servers outside Egypt (Google regions). Some data stays only on your device if you use the platform without an account.',
      ],
    ],
  },
  {
    h: ['من يستطيع قراءتها', 'Who can read it'],
    p: [
      [
        'قواعد الوصول في قاعدة البيانات تمنع أي مستخدم من قراءة بيانات مستخدم آخر: ملفك الصحي وملفاتك الطبية وتذكيراتك لا تُفتح إلا بحسابك. لا توجد أي شاشة في المنصة ولا قاعدة تسمح لفريق العمل بفتح ملفات مستخدم آخر. البيانات نفسها محفوظة داخل مشروع Google Firebase الخاص بالمنصة، ومن يملك صلاحية إدارة هذا المشروع يستطيع الوصول إليها من لوحة تحكم Google.',
        'The database access rules stop any user from reading another user\'s data: your health profile, medical files and reminders open only with your own account. No screen in the app and no rule lets staff open another user\'s files. The data itself lives in the app\'s own Google Firebase project, and whoever administers that project can reach it from the Google console.',
      ],
      [
        'موظفو الصيدلية أو الشريك قد يروا بيانات الطلب الذي قدّمته لهم بنفسك، ولا يروا ملفك الصحي.',
        'Pharmacy or partner staff may see the details of an order you placed with them; they do not see your health profile.',
      ],
    ],
  },
  {
    h: ['المساعد الذكي', 'The assistant'],
    p: [
      [
        'عندما تكتب سؤالًا للمساعد، يُرسَل نص سؤالك أو الصورة التي اخترتها إلى مزوّد ذكاء اصطناعي خارجي مثل Google Gemini أو Groq لتوليد الإجابة. لا ترسل بيانات لا تريد معالجتها خارجيًا.',
        'When you write a question to the assistant, the text of your question or the image you chose is sent to an external AI provider such as Google Gemini or Groq to generate the answer. Do not send data you do not want processed outside.',
      ],
    ],
  },
  {
    h: ['الروشتات والمحادثات والطلبات', 'Prescriptions, chats and orders'],
    p: [
      [
        'إذا أرسلت روشتة أو طلبًا إلى صيدلية، ترى الصيدلية المعيّنة ما أرسلته لها لتنفيذ الطلب. محادثات العميل والصيدلية وخيوط الروشتات خاصة بين الطرفين؛ لا توجد شاشة مالك أو أدمن داخل المنصة لقراءة محتواها، وقواعد الوصول مصممة لمنع ذلك. يبقى من يملك صلاحية إدارة مشروع Firebase نفسه قادرًا تقنيًا على الوصول من لوحة Google، لذلك تُحمى حسابات الإدارة بعناية.',
        'If you send a prescription or order to a pharmacy, the assigned pharmacy sees what you sent it to fulfil the order. Customer-pharmacy chats and prescription threads are private between the two parties; there is no owner or admin screen in the app for reading their contents, and access rules are designed to prevent that. Whoever administers the Firebase project itself can technically reach data from the Google console, so admin accounts must be protected carefully.',
      ],
      [
        'عند استخدام قراءة الروشتة أو المساعد، قد تُرسل الصورة أو النص الذي اخترته إلى مزوّد ذكاء اصطناعي خارجي (Google Gemini أو Groq حسب الميزة والإعداد) لتوليد النتيجة. لا ترفع صورة أو نصًا لا تريد معالجته خارجيًا، واحذف من الصورة أي بيانات غير لازمة قبل الرفع.',
        'When you use prescription reading or the assistant, the image or text you chose may be sent to an external AI provider (Google Gemini or Groq, depending on the feature and configuration) to generate the result. Do not upload an image or text you do not want processed externally, and remove unnecessary details from the image first.',
      ],
    ],
  },
  {
    h: ['قاعدة الأوفلاين والموقع والصور', 'Offline database, location and images'],
    p: [
      [
        'التطبيق المثبت قد ينزّل قاعدة بيانات الأدوية النصية كاملة صامتًا في الخلفية ويحدّث الأجزاء المتغيرة عند عودة الاتصال، حتى يعمل البحث والبدائل دون إنترنت. هذه القاعدة بيانات أدوية عامة، وليست ملفك الصحي أو محادثاتك أو روشتاتك أو طلباتك، ولا تُحفظ صور الأدوية كلها على جهازك؛ الصور تُحمّل عبر الإنترنت.',
        'The installed app may silently download the full text medicine database in the background and update changed parts when connectivity returns, so search and alternatives work offline. This is public medicine data, not your health profile, chats, prescriptions or orders, and medicine images are not all stored on your device; images load online.',
      ],
      [
        'لا نطلب موقعك الدقيق ولا نحدد دولتك من عنوان IP عند فتح المنصة. إذا فتحت ميزة تحتاج موقعًا، يطلب المتصفح أو الجهاز إذنك أولًا، ويمكنك الرفض واختيار المحافظة أو المدينة يدويًا. صورة حساب Google تأتي من حسابك نفسه؛ لا نرسل بريدك إلى خدمة صور خارجية لبناء صورة بديلة.',
        'We do not request your precise location or detect your country from your IP address when you open the platform. If you open a feature that needs location, your browser or device asks permission first; you can refuse and choose governorate or city manually. Your Google profile picture comes from your account itself; we do not send your email to an external avatar service to build a substitute picture.',
      ],
    ],
  },
  {
    h: ['الإشعارات', 'Notifications'],
    p: [
      [
        'تُستخدم فقط لتنبيهات الجرعات والمواعيد التي تفعّلها، ويمكن إيقافها من إعدادات الجهاز أو من المنصة.',
        'They are used only for the dose and appointment alerts you turn on, and you can stop them from your device settings or from the platform.',
      ],
    ],
  },
  {
    h: ['مدة الاحتفاظ', 'How long we keep it'],
    p: [
      [
        'تبقى بياناتك ما دام حسابك. حذف ملف طبي أو تذكير من داخل المنصة يزيله من قاعدة البيانات ومن مساحة التخزين، وقد تبقى منه نسخة في نسخ Google الاحتياطية لفترة محدودة قبل أن تُستبدل.',
        'Your data stays while your account exists. Deleting a medical file or a reminder in the app removes it from the database and from file storage; a copy may remain in Google\'s backups for a limited period before it is replaced.',
      ],
    ],
  },
  {
    h: ['حقوقك', 'Your rights'],
    p: [
      [
        'طبقًا لقانون حماية البيانات الشخصية المصري رقم 151 لسنة 2020، لك حق الوصول إلى بياناتك وتصحيحها وحذفها وسحب موافقتك. من صفحة حسابك تقدر تنزّل نسخة من بياناتك وتحذف حسابك بنفسك بعد إعادة تأكيد هويتك؛ ولو عندك طلبات أو روشتات مشتركة مع صيدلية، الحذف النهائي يتم من الخادم بطلب على '+ SUPPORT + 'من بريد الحساب حتى لا تضيع سجلات الصيدلية.',
        'Under the Egyptian Personal Data Protection Law No. 151 of 2020 you have the right to reach your data, correct it, delete it and withdraw your consent. From your account page you can download a copy of your data and delete your account yourself after re-confirming your identity; if you have orders or prescriptions shared with a pharmacy, final erasure is done server-side on request to '+ SUPPORT + 'from the account email, so pharmacy records are not destroyed.',
      ],
    ],
  },
  {
    h: ['الأطفال', 'Children'],
    p: [
      [
        'المنصة غير موجهة لمن هم دون 16 عامًا إلا بإشراف ولي أمر، وميزات العائلة مخصصة للولي أمر يدير أدوية أسرته.',
        'The platform is not aimed at anyone under 16 except under a guardian\'s supervision, and the family features are for a guardian managing their household\'s medicines.',
      ],
    ],
  },
  {
    h: ['التغييرات', 'Changes'],
    p: [
      [
        'قد تتحدث هذه السياسة، وسيظهر تاريخ آخر تحديث في أعلى الصفحة.',
        'This policy may be updated, and the date of the last update appears at the top of the page.',
      ],
    ],
  },
];

function LegalPage({ kind }: { kind: 'terms'| 'privacy'}) {
  const { lang } = useLang();
  const sections = kind === 'terms'? TERMS : PRIVACY;
  const title =
    kind === 'terms'
      ? tr(lang, 'شروط الاستخدام', 'Terms of Use')
      : tr(lang, 'سياسة الخصوصية', 'Privacy Policy');
  const other =
    kind === 'terms'
      ? { to: '/privacy', label: tr(lang, 'سياسة الخصوصية', 'Privacy Policy') }
      : { to: '/terms', label: tr(lang, 'شروط الاستخدام', 'Terms of Use') };
  const updated = tr(lang, 'آخر تحديث: 21 ديسمبر 2026', 'Last updated: 21 December 2026');

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [kind]);

  return (
    <main className="wrap"style={{ maxWidth: '760px', margin: '0 auto', padding: '20px 16px 60px'}}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '6px'}}>
        <Link to="/"style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none', color: 'var(--ds-ink)', fontSize: '0.86rem'}}>
          <Icon name="arrowLeft"size={16} />
          {tr(lang, 'رجوع للرئيسية', 'Back to home')}
        </Link>
        <Link to={other.to} style={{ textDecoration: 'none', color: 'var(--ds-muted)', fontSize: '0.84rem'}}>
          {other.label}
        </Link>
      </div>

      <h1 style={{ fontSize: '1.35rem', fontWeight: 600, color: 'var(--ds-ink)', margin: '14px 0 4px'}}>
        {title}
      </h1>
      <p style={{ margin: '0 0 18px', color: 'var(--ds-muted)', fontSize: '0.82rem'}}>
        {tr(lang, 'دوايا | DAWAYA', 'DAWAYA')} · {updated}
      </p>

      <div style={{ display: 'grid', gap: '12px'}}>
        {sections.map((s, i) => (
          <section key={i} className="card"style={{ padding: '16px 18px', borderRadius: 'var(--ds-r-md)'}}>
            <h2 style={{ fontSize: '0.98rem', fontWeight: 600, color: 'var(--ds-ink)', margin: '0 0 8px'}}>
              {lang === 'ar'? s.h[0] : s.h[1]}
            </h2>
            {s.p.map((para, j) => (
              <p key={j} style={{ margin: j === 0 ? 0 : '10px 0 0', color: 'var(--ds-ink)', fontSize: '0.9rem', lineHeight: 1.75 }}>
                {lang === 'ar'? para[0] : para[1]}
              </p>
            ))}
          </section>
        ))}
      </div>

      <p style={{ marginTop: '18px', color: 'var(--ds-muted)', fontSize: '0.84rem'}}>
        {tr(lang, 'للتواصل:', 'Contact:')}{' '}
        <a href={'mailto:'+ SUPPORT} style={{ color: 'var(--ds-ink)'}}>{SUPPORT}</a>
      </p>
    </main>
  );
}

export function TermsPage() {
  return <LegalPage kind="terms"/>;
}

export function PrivacyPage() {
  return <LegalPage kind="privacy"/>;
}

export function SourcesPage() {
  const { lang } = useLang();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  const L = (ar: string, en: string) => (lang === 'ar'? ar : en);
  const card: CSSProperties = { padding: '16px 18px', borderRadius: 'var(--ds-r-md)' };
  const h2: CSSProperties = { fontSize: '0.98rem', fontWeight: 600, color: 'var(--ds-ink)', margin: '0 0 8px' };
  const para: CSSProperties = { margin: '10px 0 0', color: 'var(--ds-ink)', fontSize: '0.9rem', lineHeight: 1.75 };
  const link: CSSProperties = { color: 'var(--ds-ink)', textDecoration: 'underline' };
  return (
    <main className="wrap"style={{ maxWidth: '760px', margin: '0 auto', padding: '20px 16px 60px'}}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginBottom: '6px'}}>
        <Link to="/"style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none', color: 'var(--ds-ink)', fontSize: '0.86rem'}}>
          <Icon name="arrowLeft"size={16} />
          {L('رجوع للرئيسية', 'Back to home')}
        </Link>
        <Link to="/terms"style={{ textDecoration: 'none', color: 'var(--ds-muted)', fontSize: '0.84rem'}}>
          {L('شروط الاستخدام', 'Terms of Use')}
        </Link>
      </div>

      <h1 style={{ fontSize: '1.35rem', fontWeight: 600, color: 'var(--ds-ink)', margin: '14px 0 4px'}}>
        {L('المصادر وحقوق البيانات', 'Sources and data licences')}
      </h1>
      <p style={{ margin: '0 0 18px', color: 'var(--ds-muted)', fontSize: '0.82rem'}}>
        {L('دوايا | DAWAYA', 'DAWAYA')}
      </p>

      <div style={{ display: 'grid', gap: '12px'}}>
        <section className="card"style={card}>
          <h2 style={h2}>{L('بيانات الأسعار', 'Price data')}</h2>
          <p style={{ ...para, margin: 0 }}>
            {L(
              'أسعار الأدوية على دوايا مأخوذة من قاعدة Egyptian Drug Database (eg-drugs) التي يجمعها Mahmoud Mohamed، والمنشورة برخصة Creative Commons Attribution 4.0 الدولية (CC BY 4.0). تُطابَق الأسعار مع هذه القاعدة أسبوعياً.',
              'Medicine prices on DAWAYA come from the Egyptian Drug Database (eg-drugs) compiled by Mahmoud Mohamed, published under the Creative Commons Attribution 4.0 International licence (CC BY 4.0). Prices are matched against that database every week.'
            )}
          </p>
          <p style={para}>
            <a href="https://github.com/mahmoudfalous/eg-drugs"target="_blank"rel="noopener noreferrer"style={link}>
              github.com/mahmoudfalous/eg-drugs
            </a>
            {' · '}
            <a href="https://creativecommons.org/licenses/by/4.0/"target="_blank"rel="noopener noreferrer"style={link}>
              CC BY 4.0
            </a>
          </p>
        </section>

        <section className="card"style={card}>
          <h2 style={h2}>{L('بيانات الأدوية', 'Medicine data')}</h2>
          <p style={{ ...para, margin: 0 }}>
            {L(
              'بيانات الأدوية الأساسية (الاسم التجاري بالعربية والإنجليزية، المادة الفعالة، الشركة، الشكل الدوائي، العبوة) مصدرها نفس القاعدة أعلاه. أما بيانات الأمان الدوائي فمصدرها نشرة الدواء الرسمية لكل مادة فعالة، وكل حكم على الموقع مذكور بجانبه النص الذي بُني عليه ورابطه.',
              'Core medicine data (trade name in Arabic and English, active ingredient, company, dosage form, pack) comes from the same database. Safety information comes from the official product leaflet for each active ingredient, and every verdict on the site shows the sentence it was built on, with its link.'
            )}
          </p>
        </section>

        <section className="card"style={card}>
          <h2 style={h2}>{L('كيف نتعامل مع السعر', 'How we handle a price')}</h2>
          <p style={{ ...para, margin: 0 }}>
            {L(
              'السعر المعروض استرشادي، وقد يختلف عن سعر الصيدلية. القاعدة التي نعتمدها لا تنشر تاريخاً لكل سعر، لذلك نذكر على صفحة الدواء تاريخ آخر مطابقة مع المصدر، وهو تاريخ مراجعتنا وليس تاريخ تغيّر السعر في السوق. وإذا اختلف السعر مع المصدر بأكثر من ثلاثة أضعاف في أي اتجاه، لا نطبّقه تلقائياً: يبقى السعر المعروض كما هو ويُراجَع يدوياً قبل أي تغيير.',
              'The price shown is indicative and may differ from the pharmacy price. The source does not publish a date for each price, so each medicine page shows the date we last matched it to the source, which is our review date and not the date the market price changed. If the source disagrees with the price on the site by more than a factor of three in either direction, we do not apply it automatically: the price shown stays as it is and is reviewed by hand first.'
            )}
          </p>
        </section>

        <section className="card"style={card}>
          <h2 style={h2}>{L('حالة التحقق والباركود', 'Verification status and barcodes')}</h2>
          <p style={{ ...para, margin: 0 }}>
            {L(
              'قاعدة بيانات دوايا ليست موثقة بالكامل. تظهر حالة التحقق لكل مستحضر، والسجلات المصححة تظل «تحتاج تحقق» حتى اعتماد صيدلي أو نشرة مصرية مؤكدة. الباركود المعروض هو باركود مسجل في البيانات، ولا يوصف بأنه موثق ولا يُنشر كمعرّف عالمي إلا إذا كانت حالة تحققه مثبتة صراحة.',
              'The DAWAYA database is not verified as a whole. Verification status is shown per product, and corrected records remain “needs verification” until pharmacist approval or a confirmed Egyptian leaflet. A displayed barcode is a recorded barcode; it is not described as verified or published as a global identifier unless its verification is explicitly established.'
            )}
          </p>
          <p style={para}>
            {L('وجدت خطأ في دواء أو سعر أو باركود؟ ', 'Found an error in a medicine, price or barcode? ')}
            <Link rel="nofollow" to="/report-error" style={link}>
              {L('بلّغ عنه هنا', 'Report it here')}
            </Link>
            {L(' واذكر اسم الدواء ورابط صفحته.', ' and include the medicine name and page link.')}
          </p>
        </section>

        <section className="card"style={card}>
          <h2 style={h2}>{L('جهات رسمية', 'Official bodies')}</h2>
          <p style={{ ...para, margin: 0 }}>
            {L(
              'المرجع الرسمي لتسجيل الأدوية في مصر هو هيئة الدواء المصرية. دوايا لا تنشر أسعاراً رسمية ولا تدّعي ذلك، والمرجع النهائي للسعر هو السعر المطبوع على العلبة والصيدلية.',
              'The official reference for medicine registration in Egypt is the Egyptian Drug Authority. DAWAYA does not publish official prices and does not claim to; the final reference for a price is the price printed on the pack and the pharmacy.'
            )}
          </p>
          <p style={para}>
            <a href="https://edaegypt.gov.eg"target="_blank"rel="noopener noreferrer"style={link}>
              edaegypt.gov.eg
            </a>
          </p>
        </section>
      </div>

      <p style={{ marginTop: '18px', color: 'var(--ds-muted)', fontSize: '0.84rem'}}>
        {L('للتواصل:', 'Contact:')}{' '}
        <a href={'mailto:'+ SUPPORT} style={{ color: 'var(--ds-ink)'}}>{SUPPORT}</a>
      </p>
    </main>
  );
}

export function AboutPage() {
  const { lang } = useLang();
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  return (
    <main className="wrap" style={{ maxWidth: '760px', margin: '0 auto', padding: '20px 16px 60px' }}>
      <h1 style={{ fontSize: '1.35rem', fontWeight: 600, color: 'var(--ds-ink)' }}>{L('عن دوايا', 'About DAWAYA')}</h1>
      <section className="card" style={{ padding: '16px 18px', borderRadius: 'var(--ds-r-md)', lineHeight: 1.8 }}>
        <p>{L('دوايا منصة معلومات دوائية للسوق المصري: أسعار استرشادية مسجلة بتاريخها، بدائل بنفس المادة الفعالة، فحص تداخلات وحساسية، جرعات أطفال، وقراءة روشتات. دوايا ليست عيادة ولا صيدلية ولا تصرف الدواء، ولا تقدم تشخيصًا أو وصفة.', 'DAWAYA is a medicine-information platform for the Egyptian market: indicative recorded prices with dates, alternatives with the same active ingredient, interaction and allergy checks, children doses, and prescription reading. DAWAYA is not a clinic or pharmacy, does not dispense medicine, and does not diagnose or prescribe.')}</p>
        <p>{L('الأسعار ليست رسمية ولا عروض بيع، وقاعدة البيانات ليست موثقة بالكامل؛ تظهر حالة التحقق لكل مستحضر. راجع منهجية البيانات والمصادر، وبلّغ عن أي خطأ لتصحيحه.', 'Prices are not official prices or offers for sale, and the database is not verified as a whole; verification status is shown per product. See our methodology and sources, and report any error so it can be corrected.')}</p>
        <p><Link to="/medicines">{L('دليل الأدوية والأسعار', 'Medicine and price directory')}</Link>{' · '}<Link to="/interactions">{L('فحص التداخلات', 'Interaction checker')}</Link>{' · '}<Link to="/methodology">{L('منهجية البيانات', 'Data methodology')}</Link>{' · '}<Link to="/sources">{L('المصادر وحالة التحقق', 'Sources and verification status')}</Link>{' · '}<Link rel="nofollow" to="/report-error">{L('بلّغ عن خطأ', 'Report an error')}</Link>{' · '}<Link to="/privacy">{L('سياسة الخصوصية', 'Privacy policy')}</Link>{' · '}<Link to="/terms">{L('شروط الاستخدام', 'Terms of use')}</Link>{' · '}<Link to="/contact">{L('تواصل معنا', 'Contact us')}</Link></p>
        <p>{L('كيف تتم المراجعة: بلاغات الأخطاء تدخل قائمة مراجعة ولا تغيّر صفحة الدواء تلقائيًا. التصحيح يُنشر بعد التحقق من مصدر رسمي أو نشرة مصرية، ولا يرفع حالة تحقق المستحضر وحده؛ الاعتماد الصيدلي خطوة منفصلة تظهر نتيجتها في حالة التحقق. لا ننشر تقييمات أو آراء مستخدمين أو أسماء مراجعين غير موثقة.', 'How review works: error reports enter a review queue and never change a medicine page automatically. A correction is published after checking an official source or Egyptian leaflet and does not by itself raise a product verification status; pharmacist approval is a separate step reflected in that status. We do not publish ratings, user reviews, or unverified reviewer names.')}</p>
      </section>
    </main>
  );
}

export function ContactPage() {
  const { lang } = useLang();
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const subject = encodeURIComponent(L('بلاغ عن خطأ في دواء', 'Medicine data error report'));
  const body = encodeURIComponent(L('اسم الدواء:\nرابط الصفحة:\nالخطأ الذي رأيته:\nالمصدر أو صورة العلبة إن وجدت:\n', 'Medicine name:\nPage link:\nError you saw:\nSource or pack photo if available:\n'));
  return (
    <main className="wrap" style={{ maxWidth: '760px', margin: '0 auto', padding: '20px 16px 60px' }}>
      <h1 style={{ fontSize: '1.35rem', fontWeight: 600, color: 'var(--ds-ink)' }}>{L('تواصل مع دوايا', 'Contact DAWAYA')}</h1>
      <section className="card" style={{ padding: '16px 18px', borderRadius: 'var(--ds-r-md)', lineHeight: 1.8 }}>
        <p>{L('للإبلاغ عن خطأ في دواء أو سعر أو باركود، أو لطلبات الخصوصية والاستفسارات العامة، راسلنا واذكر اسم الدواء ورابط صفحته. لا ترسل بيانات طبية حساسة غير لازمة لوصف المشكلة.', 'To report an error in a medicine, price or barcode, or for privacy requests and general questions, email us with the medicine name and page link. Do not send sensitive medical details that are not needed to describe the issue.')}</p>
        <p><Link rel="nofollow" to="/report-error">{L('بلّغ عن خطأ في دواء', 'Report a medicine error')}</Link>{' · '}<a href={`mailto:${SUPPORT}?subject=${subject}&body=${body}`}>{L('أو بالبريد', 'or by email')}</a>{' · '}<a href={'mailto:' + SUPPORT}>{SUPPORT}</a></p>
        <p>{L('في الطوارئ اتصل بالإسعاف 123 أو توجه لأقرب طوارئ. دوايا لا تقدم تشخيصًا أو وصفة عبر البريد.', 'In an emergency call 123 or go to the nearest emergency department. DAWAYA does not diagnose or prescribe by email.')}</p>
      </section>
    </main>
  );
}
