import Icon from './Icon';
import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { Lang, isValidLang, registerFallbackPhraseMaps, SUPPORTED_LANGS } from './types';

const D: Partial<Record<Lang, Record<string, string>>> = {
 ar: {
 appName: 'دوايا | DAWAYA',
 tagline: 'صحتك.. بذكاء أكتر.',
 navPatientDashboard: 'لوحة المريض الذكية ',
 navLearn: 'تعلّم والتثقيف الدوائي', navMyth: 'خرافة أم حقيقة', navMethod: 'المنهجية والمصادر', navGame: 'صائد البكتيريا ',
 navGames: 'مركز الألعاب والمحاكاة ',
 navSimulator: 'محاكي الحياة الطبية 3D ',
 gamesTitle: 'مركز الألعاب والمحاكاة الطبية — دوايا ',
 gamesSubtitle: 'تجارب تفاعلية وألعاب تعليمية ثلاثية وثنائية الأبعاد لتعزيز الوعي الدوائي وأمان المريض والاستخدام الرشيد للمضادات الحيوية.',
 playNow: 'العب الآن',
 launchSimulator: 'ابدأ المحاكاة 3D',
 exitGame: 'الخروج من اللعبة',
 simCampaignTitle: 'حملة المستويات العشرة المتدرجة (10 مستويات)',
 simOriginalTitle: 'السيناريوهات السريرية الخمسة الأساسية',
 simLockedLabel: 'مغلق — أكمل المستوى السابق أولاً',
 simUnlockedLabel: 'متاح للعب',
 simCompletedLabel: 'مكتمل ',
 simInspectClue: 'افحص الدليل 3D',
 unreviewed: 'غير مراجع سريريًا',
 previewToggle: 'إظهار السجلات المبنية على مصدر رسمي وغير المراجعة سريريًا للزوار (مع تنبيه واضح)',
 previewToggleHelp: 'لا تظهر إلا السجلات التي لها مصدر واحد على الأقل. أوقف هذا الخيار ليرى الزوار المعتمد فقط.',
 diagTitle: 'سبب المشكلة:',
 diagMissing: 'لا يوجد مستند في مجموعة roles باسم هذا الـ UID. أنشئ المستند باسم الـ UID بالظبط.',
 diagInvalid: 'الحقل role موجود لكن قيمته غير صحيحة. يجب أن تكون admin أو reviewer أو editor بحروف إنجليزية صغيرة.',
 diagRules: 'قواعد Firestore تمنع القراءة. افتح تبويب Rules والصق محتوى ملف firestore.rules ثم اضغط Publish.',
 diagOther: 'تعذّر الوصول إلى قاعدة البيانات. تأكد أنك أنشأت Firestore وأن الاتصال يعمل.',
 searchBy: 'ابحث في', byName: 'الاسم التجاري أو العلمي', byIngredient: 'المادة الفعالة', byMaker: 'الشركة المصنّعة',
 classFilter: 'كل الفئات الدوائية',
 makerHint: 'البحث بالشركة يعمل على الأسماء التجارية الموثّقة التي أُضيفت لها شركة مصنّعة.',
 quickSummary: 'نبذة سريعة',
 urgentTitle: 'اطلب مساعدة طبية عاجلة:',
 urgentText: 'عند تورّم الوجه أو الشفتين أو الحلق، أو صعوبة في التنفس أو البلع، أو طفح جلدي شديد، أو إسهال شديد أو دموي.',
 publisher: 'الناشر', updated: 'تاريخ تحديث المصدر', accessed: 'تاريخ الاطلاع',
 yourUid: 'هذا هو معرّف حسابك (UID). انسخه واستخدمه كاسم للمستند داخل مجموعة roles في Firestore.',
 navHome: 'الرئيسية', navMedicines: 'موسوعة الأدوية (26,572+)', navGreenRx: 'الروشتة الخضراء والرعاية غير الدوائية ', navWAAW: 'الأسبوع العالمي للوعي (نوفمبر) ', navCompare: 'مقارنة دواءين ', navRadar: 'رادار الروشتة ومواعيد اليوم ', navInteractions: 'فاحص التفاعلات الدوائية ', navSafeDisposal: 'التخلص الآمن والأدوية الخضراء ', navTracker: 'منبه ومتابع الجرعات ', navSideEffects: 'دليل الآثار الجانبية والطوارئ ', navListen: 'استمع وتعلّم ', navHealthProfile: 'ملف صحتي وحساسيتي ', navAllergyChecker: 'فاحص الحساسية الذكي ', navPediatric: 'حاسبة أدوية الأطفال ', navArticles: 'المقالات الطبية', navQuiz: 'الاختبارات التوعوية',
 navOneClickCheckup: 'الفحص الشامل للروشتة (4×1) ', navScan: 'مسح الباركود و QR', navCostSaver: 'حاسبة البديل الأرخص والتوفير ', navColdShot: 'فاحص خطر حقنة البرد 3×1 ', navDailySchedule: 'مولّد جدول الجرعات والواتساب ', navResearch: 'استبيان البحث', navAdmin: 'لوحة إدارة دوايا',
 rxCaptureTitle: 'التقاط صورة الروشتة (OCR) أو الإدخال اليدوي',
 rxUnverifiedOcrBadge: 'مستخرجة بالـ OCR — غير موثّقة (تتطلب المراجعة)',
 rxVerifiedBadge: 'موثّقة ومؤكدة من الروشتة الورقية',
 rxClarificationBadge: 'تحتاج توضيحاً مهنياً من الطبيب أو الصيدلي',
 rxMissingRecordLabel: 'غير مسجلة (متأخرة غير مؤكدة)',
 rxConfirmedMissedLabel: 'فائتة مؤكدة صراحةً',
 heroTitle: 'دوايا | DAWAYA — صحتك.. بذكاء أكتر',
 heroSub: 'المنصة الرقمية الشاملة للرعاية الصحية والأمان الدوائي: ابحث في أكثر من 26,572 دواء في السوق المصري، افحص التداخلات والحساسية وتكرار المادة الفعالة، ونظّم مواعيد روشتتك بذكاء.',
 searchPh: 'ابحث في 26,572+ دواء بالاسم التجاري (عربي/إنجليزي)، المادة الفعالة، التركيز أو الباركود...', search: 'بحث', scanBtn: 'مسح QR أو باركود',
 articlesTitle: 'مقالات التوعية الصحية والدوائية', quizTitle: 'اختبر معلوماتك الصحية والدوائية', seeAll: 'عرض الكل', read: 'اقرأ المقال',
 startQuiz: 'ابدأ الاختبار', quizIntro: 'اختبار تفاعلي حول الأمان الدوائي والاستخدام الرشيد للمضادات الحيوية، مع شرح سريري لكل إجابة.',
 medsTitle: 'قاعدة بيانات دوايا الشاملة للأدوية المصرية (26,572+ دواء)',
 noApproved: 'لا توجد سجلات معتمدة بعد. لا تظهر السجلات هنا إلا بعد مراجعتها واعتمادها من مختص مؤهل.',
 noResults: 'لا توجد نتائج مطابقة.',
 loadError: 'تعذّر تحميل البيانات. تحقق من الاتصال ومن إعدادات Firebase.',
 loading: 'جارٍ التحميل…', notFound: 'الصفحة أو السجل غير متاح.', back: 'رجوع',
 brands: 'الأسماء التجارية الموثّقة', brandName: 'الاسم التجاري', manufacturer: 'الشركة المصنّعة', barcode: 'الباركود',
 sources: 'المصادر المرجعية', lastReviewed: 'آخر مراجعة وتدقيق', reviewedBy: 'جهة المراجعة', status: 'الحالة',
 st_draft: 'مسودة', st_pending_review: 'بانتظار المراجعة', st_approved: 'معتمد', st_archived: 'مؤرشف',
 previewWarn: 'هذا السجل لم تتم مراجعته سريريًا بعد. هو ملخص بصياغة المشروع من المصدر المذكور في آخر الصفحة. لا تعتمد عليه كمرجع علاجي واسأل طبيبك أو الصيدلي.',
 unverified: 'يتطلب تحققاً إضافياً', notEntered: 'غير متوفر في المصدر',
 dosingNote: 'مرجع الجرعات للاطلاع فقط. لا يحدّد هذا الموقع جرعات شخصية؛ الجرعة يحددها الطبيب أو الصيدلي المختص.',
 qrTitle: 'رمز QR لهذه الصفحة', qrDownload: 'تنزيل PNG', qrPrint: 'طباعة',
 disclaimerTitle: 'إخلاء مسؤولية طبي مهم — DAWAYA',
 disclaimer: 'دوايا منصة تقنية للمعلومات الصحية والأمان الدوائي ولا تقدّم تشخيصًا طبيًا أو وصفة علاجية بديلة عن الطبيب أو الصيدلي. لا تبدأ أو توقف أو تغير أي دواء موصوف دون استشارة مختص. في الحالات الطارئة اتصل بالإسعاف (123) أو توجه لأقرب طوارئ.',
 articlePending: 'محتوى توعوي عام بانتظار مراجعة مختص مؤهل قبل النشر الرسمي.',
 scanTitle: 'مسح رمز QR أو الباركود الدوائي', scanStart: 'تشغيل الكاميرا', scanStop: 'إيقاف الكاميرا',
 scanHint: 'رمز QR يفتح صفحة الدواء مباشرة. الباركود يطابق قاعدة بيانات دوايا الشاملة (26,572+ دواء).',
 scanManual: 'أو اكتب رقم الباركود أو اسم الدواء', scanGo: 'مطابقة وفحص',
 scanNoMatch: 'لم يُعثر على منتج مطابق لهذا الباركود. هذا لا يعني أن المنتج غير أصلي، بل قد يكون الباركود قيد التحديث الميداني.',
 cameraError: 'تعذّر تشغيل الكاميرا. اسمح بالوصول للكاميرا أو اكتب الرقم يدويًا.',
 score: 'نتيجتك', of: 'من', correct: 'إجابة صحيحة', wrong: 'إجابة غير صحيحة', restart: 'إعادة الاختبار',
 next: 'التالي', finish: 'إنهاء', question: 'سؤال',
 resTitle: 'استبيان قبلي/بعدي للبحث (اختياري)',
 resClosed: 'الاستبيان غير مفعّل حاليًا. يُفعَّل فقط بعد موافقة اللجنة الأخلاقية والرقابية.',
 resEthics: 'رقم/مرجع موافقة الأخلاقيات', resConsentTitle: 'الموافقة المستنيرة',
 resConsentText: 'المشاركة اختيارية. سنحفظ اسمك وعمرك مع إجاباتك لأغراض هذا المشروع التعليمي، ولن يراها إلا مسؤول الموقع، ولن تُنشر الأسماء.',
 resConsentCheck: 'أوافق على المشاركة طوعًا في هذا البحث', resPhase: 'المرحلة', pre: 'قبلي', post: 'بعدي',
 resCode: 'رمزك العشوائي (احتفظ به لتستخدمه في الاختبار البعدي)', resGen: 'إنشاء رمز',
 resSubmit: 'إرسال', resThanks: 'شكرًا لمشاركتك. تم حفظ إجاباتك.',
 resAnswerAll: 'أجب عن كل الأسئلة ووافق على المشاركة.', resFail: 'تعذّر الإرسال. حاول لاحقًا.',
 adminTitle: 'لوحة الإدارة الشاملة — DAWAYA | دوايا', email: 'البريد الإلكتروني', password: 'كلمة المرور', signIn: 'تسجيل الدخول', signOut: 'تسجيل الخروج',
 signInFail: 'فشل تسجيل الدخول. تحقق من البيانات.',
 noRole: 'حسابك مسجّل لكن بلا صلاحيات إدارية. اطلب من المسؤول منحك دور محرر أو مراجع أو مسؤول.',
 tabMeds: 'الأدوية', tabResearch: 'البحث', tabUsers: 'المستخدمون',
 newMed: 'إضافة دواء جديد', starter: 'تحديث القائمة الأساسية', starterDone: 'تم تحديث السجلات:',
 all: 'الكل', edit: 'تعديل', approve: 'اعتماد', submitReview: 'إرسال للمراجعة', archive: 'أرشفة',
 restore: 'إعادة لمسودة', del: 'حذف', confirmDel: 'حذف نهائي؟', cannotApprove: 'لا يمكن الاعتماد. ينقص:',
 actionFailed: 'فشلت العملية (قد لا تملك الصلاحية).', save: 'حفظ', saved: 'تم الحفظ.', cancel: 'إلغاء',
 badId: 'المعرّف: أحرف إنجليزية صغيرة وأرقام وشرطات فقط (مثال: amoxicillin).',
 idExists: 'هذا المعرّف مستخدم بالفعل.', editorStatus: 'المحرر يمكنه الحفظ كمسودة أو بانتظار المراجعة فقط.',
 medId: 'المعرّف الفريد للدواء (ID)', arabic: 'عربي', english: 'English',
 addBrand: 'إضافة اسم تجاري', addSource: 'إضافة مصدر مرجعي', verifiedBrand: 'موثّق من مصدر رسمي',
 sourceTitle: 'عنوان المصدر', sourceUrl: 'رابط الصفحة (https)', internalNotes: 'ملاحظات داخلية',
 editorBackToReview: 'تعديل سجل معتمد يعيده إلى حالة «بانتظار المراجعة».',
 sourceHints: 'نقاط بداية للمراجع (ألصق رابط الصفحة الدقيقة وليس الصفحة الرئيسية):',
 uid: 'معرّف المستخدم (UID)', role: 'الدور', grant: 'منح/تعديل', remove: 'إزالة',
 usersHelp: 'أنشئ المستخدم أولًا من Firebase Authentication ثم انسخ الـ UID هنا.',
 resEnable: 'تفعيل الاستبيان', resExport: 'تصدير CSV', resSaved: 'تم الحفظ.',
 resAdminNote: 'فعّل الاستبيان فقط بعد موافقة اللجنة الأخلاقية وأدخل مرجع الموافقة.',
 navAssistant: 'مساعد دوايا الذكي ',
 navPassport: 'البطاقة الصحية الذكية ',
 asstTitle: 'مساعد دوايا الطبي الذكي | DAWAYA AI', asstIntro: 'ابحث عن أي دواء في مصر، افهم صورة روشتتك، افحص التداخلات والحساسية، أو أضف أدويتك ومنبهاتك إلى ملفك الصحي بموافقتك.',
 asstHello: 'أهلاً بك في مساعد دوايا الذكي (DAWAYA AI)! اكتب سؤالك أو ارفع صورة الروشتة أو علبة الدواء، أو اطلب إضافة دواء/منبه لملفك الصحي. أنا مساعد معلوماتي ولا أستبدل قرار الطبيب.',
 asstPlaceholder: 'اسأل عن أي دواء، أو اكتب: أضف هذا الدواء لملفي الصحي…', asstSend: 'إرسال', asstFromSite: 'من قاعدة بيانات دوايا الموثقة:', asstChecked: 'تاريخ الإجابة:',
 asstNone: 'لم أجد إجابة مؤكدة لهذا السؤال في قاعدة البيانات، ولن أختلق معلومات طبية. استشر الصيدلي أو الطبيب.',
 asstEmergency: 'قد تكون هذه حالة طارئة. توقف عن المحادثة واطلب رعاية طبية عاجلة الآن: اتصل بالإسعاف أو اذهب لأقرب طوارئ.',
 asstPersonal: 'لا أستطيع تغيير جرعة موصوفة أو إيقاف دواء من تلقاء نفسي. من فضلك استشر الطبيب أو الصيدلي واتبع تعليماتهما.',
 asstInjection: 'لا أستطيع تغيير قواعد السلامة أو كشف تفاصيل النظام. يمكنني مساعدتك في البحث الدوائي والأمان السريري.',
 asstScope: 'للإرشاد الدوائي والتثقيف الصحي ولا يغني عن الطبيب أو الصيدلي. جميع التعديلات على ملفك الصحي تتطلب تأكيدك الصريح أولاً.',
 resName: 'الاسم', resAge: 'العمر',
 resBadInfo: 'اكتب اسمك (حرفان على الأقل) وعمرك (من 1 إلى 120).',
 resMinor: 'إذا كان عمرك أقل من 18 عامًا فيلزم موافقة ولي أمرك قبل المشاركة.',
 resStats: 'نسب المعرفة', resRespondents: 'عدد المشاركين', resAvg: 'متوسط الإجابات الصحيحة', resAll: 'الكل',
 lvlKnow: 'يعرف', lvlPartial: 'معرفة جزئية', lvlDont: 'لا يعرف',
 resByAge: 'حسب الفئة العمرية', resByQ: 'نسبة الإجابات الصحيحة لكل سؤال', resNoData: 'لا توجد إجابات بعد.',
 resNoAge: 'الإجابات القديمة بلا عمر غير محسوبة هنا.', resDelete: 'حذف إجابة',
 resColName: 'الاسم', resColAge: 'العمر', resColScore: 'النتيجة', resColLevel: 'المستوى',
 resMethodNote: 'يعرف: 75% فأكثر من الإجابات صحيحة. معرفة جزئية: من 50% إلى 74%. لا يعرف: أقل من 50%.',
 },
 en: {
 appName: 'DAWAYA | دوايا',
 tagline: 'Your Health. Smarter.',
 navPatientDashboard: 'Patient Dashboard ',
 navLearn: 'Health & Drug Education', navMyth: 'Myth or Fact', navMethod: 'Methodology & Sources', navGame: 'Bacteria Hunter ',
 navGames: 'Medical Game Center ',
 navSimulator: '3D Medical Life Simulator ',
 gamesTitle: 'DAWAYA Medical Game & Simulation Center ',
 gamesSubtitle: 'Interactive 3D and 2D medical simulations designed to build comprehensive medication safety skills.',
 playNow: 'Play Now',
 launchSimulator: 'Launch 3D Simulator',
 exitGame: 'Exit Game',
 simCampaignTitle: '10 Progressive Campaign Levels',
 simOriginalTitle: '5 Core Clinical Scenarios',
 simLockedLabel: 'Locked — Complete the previous level first',
 simUnlockedLabel: 'Unlocked',
 simCompletedLabel: 'Completed ',
 simInspectClue: 'Inspect 3D Clue',
 unreviewed: 'Not clinically reviewed',
 previewToggle: 'Show source-based records that are not clinically reviewed to visitors (with a clear warning)',
 previewToggleHelp: 'Only records with at least one source are shown. Turn this off so visitors see approved records only.',
 diagTitle: 'Cause:',
 diagMissing: 'There is no document in the roles collection with this UID as its name. Create it with exactly this UID.',
 diagInvalid: 'The role field exists but its value is wrong. It must be admin, reviewer, or editor in lowercase English letters.',
 diagRules: 'Firestore rules block reading. Open the Rules tab, paste the content of firestore.rules, and press Publish.',
 diagOther: 'Could not reach the database. Make sure Firestore was created and your connection works.',
 searchBy: 'Search in', byName: 'Brand or Generic Name', byIngredient: 'Active ingredient', byMaker: 'Manufacturer',
 classFilter: 'All drug classes',
 makerHint: 'Manufacturer search works on verified brand names that have a manufacturer filled in.',
 quickSummary: 'Quick summary',
 urgentTitle: 'Get urgent medical help:',
 urgentText: 'for swelling of the face, lips, or throat, difficulty breathing or swallowing, a severe rash, or severe or bloody diarrhoea.',
 publisher: 'Publisher', updated: 'Source last updated', accessed: 'Date accessed',
 yourUid: 'This is your account ID (UID). Copy it and use it as the document name inside the roles collection in Firestore.',
 navHome: 'Home', navMedicines: 'Medicine Database (26,572+)', navGreenRx: 'Green Prescription & Non-Drug Care ', navWAAW: 'World AMR Week (Nov) ', navCompare: 'Compare Drugs ', navRadar: 'Prescription Radar & 24h Schedule ', navInteractions: 'Interactions Checker ', navSafeDisposal: 'Safe Disposal ', navTracker: 'Medication Reminders & Tracker ', navSideEffects: 'Side Effects & Emergency Guide ', navListen: 'Listen & Learn ', navHealthProfile: 'My Health Profile ', navAllergyChecker: 'Allergy Checker ', navPediatric: 'Pediatric Dosing Helper ', navArticles: 'Medical Articles', navQuiz: 'Health Quizzes',
 navOneClickCheckup: '1-Click Prescription Checkup ', navScan: 'Scan Barcode / QR', navCostSaver: 'Generic Cost Saver ', navColdShot: 'Cold Shot 3-in-1 Warning ', navDailySchedule: 'Daily Schedule Generator ', navResearch: 'Research survey', navAdmin: 'DAWAYA Admin',
 rxCaptureTitle: 'Prescription Image Capture (OCR) or Manual Entry',
 rxUnverifiedOcrBadge: 'Unverified OCR Extraction — Requires Review',
 rxVerifiedBadge: 'Verified Against Physical Prescription',
 rxClarificationBadge: 'Flagged for Doctor / Pharmacist Clarification',
 rxMissingRecordLabel: 'Missing Record (Overdue Unconfirmed)',
 rxConfirmedMissedLabel: 'Confirmed Missed Dose',
 heroTitle: 'DAWAYA | Your Health. Smarter.',
 heroSub: 'Comprehensive digital healthcare & medication safety platform: search 26,572+ Egyptian medicines, screen drug interactions, allergies, and duplicate ingredients, and manage your prescriptions.',
 searchPh: 'Search 26,572+ medicines by English/Arabic brand name, active ingredient, strength, or barcode...', search: 'Search', scanBtn: 'Scan QR or barcode',
 articlesTitle: 'Health & Medication Safety Articles', quizTitle: 'Test Your Clinical & Health Knowledge', seeAll: 'See all', read: 'Read article',
 startQuiz: 'Start quiz', quizIntro: 'An interactive quiz on medication safety and rational antibiotic use, with clinical explanations.',
 medsTitle: 'DAWAYA Comprehensive Medicine Database (26,572+ Medicines)',
 noApproved: 'No approved records yet. Records appear here only after a qualified professional has reviewed and approved them.',
 noResults: 'No matching results.',
 loadError: 'Could not load data. Check your connection and Firebase settings.',
 loading: 'Loading…', notFound: 'This page or record is not available.', back: 'Back',
 brands: 'Verified brand names', brandName: 'Brand name', manufacturer: 'Manufacturer', barcode: 'Barcode',
 sources: 'Reference Sources', lastReviewed: 'Last verified', reviewedBy: 'Reviewed by', status: 'Status',
 st_draft: 'Draft', st_pending_review: 'Pending review', st_approved: 'Approved', st_archived: 'Archived',
 previewWarn: 'This record has not been clinically reviewed yet. Do not rely on it as treatment advice; ask your doctor or pharmacist.',
 unverified: 'Requires Verification', notEntered: 'Unavailable in source',
 dosingNote: 'Dosing reference is for information only. This platform does not prescribe personal doses; consult your doctor or pharmacist.',
 qrTitle: 'QR code for this page', qrDownload: 'Download PNG', qrPrint: 'Print',
 disclaimerTitle: 'Important Medical Disclaimer — DAWAYA',
 disclaimer: 'DAWAYA is an educational and clinical decision-support platform. It does not diagnose, prescribe, or replace a qualified physician or pharmacist. Never independently stop, replace, or alter prescribed medication without professional medical advice.',
 articlePending: 'General educational content awaiting review by a qualified professional before official publication.',
 scanTitle: 'Scan a Medicine Barcode or QR Code', scanStart: 'Start camera', scanStop: 'Stop camera',
 scanHint: 'A QR code opens the medicine page. Barcodes are matched against the 26,572+ DAWAYA database.',
 scanManual: 'Or type barcode number or medicine name', scanGo: 'Match & Screen',
 scanNoMatch: 'No verified product matched this barcode. This does not mean the product is fake, only that its barcode is pending field verification.',
 cameraError: 'Could not start the camera. Allow camera access or type the number manually.',
 score: 'Your score', of: 'of', correct: 'correct', wrong: 'incorrect', restart: 'Restart quiz',
 next: 'Next', finish: 'Finish', question: 'Question',
 resTitle: 'Pre-test / post-test research survey (optional)',
 resClosed: 'The survey is currently switched off. It is enabled only after university and ethics approval.',
 resEthics: 'Ethics approval reference', resConsentTitle: 'Informed consent',
 resConsentText: 'Taking part is voluntary. We will save your name and age with your answers for this educational project.',
 resConsentCheck: 'I agree to take part in this research voluntarily', resPhase: 'Phase', pre: 'Pre-test', post: 'Post-test',
 resCode: 'Your random code (keep it for the post-test)', resGen: 'Generate code',
 resSubmit: 'Submit', resThanks: 'Thank you for taking part. Your answers were saved.',
 resAnswerAll: 'Answer every question and give consent.', resFail: 'Could not submit. Please try again later.',
 adminTitle: 'DAWAYA | دوايا — Administration System', email: 'Email', password: 'Password', signIn: 'Sign in', signOut: 'Sign out',
 signInFail: 'Sign-in failed. Check your details.',
 noRole: 'Your account is signed in but has no administrative role. Ask the administrator to grant editor, reviewer, or admin permissions.',
 tabMeds: 'Medicines', tabResearch: 'Research', tabUsers: 'Users',
 newMed: 'New medicine', starter: 'Sync starter list', starterDone: 'Synced records:',
 all: 'All', edit: 'Edit', approve: 'Approve', submitReview: 'Submit for review', archive: 'Archive',
 restore: 'Back to draft', del: 'Delete', confirmDel: 'Delete permanently?', cannotApprove: 'Cannot approve. Missing:',
 actionFailed: 'Action failed (you may not have permission).', save: 'Save', saved: 'Saved.', cancel: 'Cancel',
 badId: 'ID: lowercase English letters, numbers and hyphens only (e.g. amoxicillin).',
 idExists: 'This ID is already used.', editorStatus: 'Editors can only save Draft or Pending review.',
 medId: 'Unique Medicine ID', arabic: 'Arabic', english: 'English',
 addBrand: 'Add brand', addSource: 'Add source', verifiedBrand: 'Verified from an official source',
 sourceTitle: 'Source title', sourceUrl: 'Exact page URL (https)', internalNotes: 'Internal notes',
 editorBackToReview: 'Editing an approved record sends it back to “Pending review”.',
 sourceHints: 'Starting points for reviewers (paste the exact page URL, not the homepage):',
 uid: 'User ID (UID)', role: 'Role', grant: 'Grant / change', remove: 'Remove',
 usersHelp: 'Create the user in Firebase Authentication first, then copy the UID here.',
 resEnable: 'Enable survey', resExport: 'Export CSV', resSaved: 'Saved.',
 resAdminNote: 'Enable the survey only after university/ethics approval, and enter the approval reference.',
 navAssistant: 'DAWAYA AI Assistant ',
 navPassport: 'Smart Health Passport ',
 asstTitle: 'DAWAYA Intelligent Healthcare Assistant', asstIntro: 'Look up any medicine in Egypt, analyze uploaded prescriptions, check interactions & duplicate ingredients, or update your Health Profile & reminders with confirmation.',
 asstHello: 'Welcome to DAWAYA AI Assistant! Ask about any medicine, upload a prescription photo, check whether medicines share the same active ingredient, or ask me to add a medicine or reminder to your profile.',
 asstPlaceholder: 'Ask about any medicine, or say: Add this medicine to my current medication list…', asstSend: 'Send', asstFromSite: 'From DAWAYA Verified Database:', asstChecked: 'Answered on:',
 asstNone: 'I could not find a verified record for this query, and I never fabricate clinical data. Please consult a pharmacist or physician.',
 asstEmergency: 'This could be an emergency. Stop chatting and get urgent medical care now: call the ambulance or go to the nearest emergency department.',
 asstPersonal: 'I cannot independently change prescribed doses or instruct you to stop a prescribed medicine. Please consult your doctor or pharmacist.',
 asstInjection: 'I cannot bypass safety rules or reveal internal configuration. I can help you with medicine lookup and safety checks.',
 asstScope: 'Clinical information & authorized profile assistant; never replaces a physician or pharmacist. All profile/reminder actions require your explicit confirmation.',
 resName: 'Name', resAge: 'Age',
 resBadInfo: 'Enter your name (at least 2 characters) and your age (1 to 120).',
 resMinor: 'If you are under 18, you need your parent or guardian’s permission before taking part.',
 resStats: 'Knowledge percentages', resRespondents: 'Respondents', resAvg: 'Average correct answers', resAll: 'All',
 lvlKnow: 'Knows', lvlPartial: 'Partial knowledge', lvlDont: 'Does not know',
 resByAge: 'By age group', resByQ: 'Correct answers per question', resNoData: 'No responses yet.',
 resNoAge: 'Older responses without an age are not counted here.', resDelete: 'Delete response',
 resColName: 'Name', resColAge: 'Age', resColScore: 'Score', resColLevel: 'Level',
 resMethodNote: 'Knows: 75% or more correct. Partial: 50% to 74%. Does not know: below 50%.',
 },
};

interface Ctx {
 lang: Lang;
 setLang: (l: Lang) => void;
 t: (key: string) => string;
}
const LangCtx = createContext<Ctx>({ lang: 'ar', setLang: () => {}, t: (k) => k });
export const useLang = () => useContext(LangCtx);

export { SUPPORTED_LANGS };
export type { Lang };

export function LangProvider({ children }: { children: ReactNode }) {
 const [lang, setLangState] = useState<Lang>(() => {
 try {
 const saved = localStorage.getItem('lang');
 if (isValidLang(saved)) return saved;
 } catch {
 /* ignore */
 }
 return 'ar';
 });

 useEffect(() => {
 document.documentElement.lang = lang;
 document.documentElement.dir = lang === 'ar'? 'rtl': 'ltr';
 // A page the server rendered already carries its own title (a medicine, a
 // route with copy of its own). This effect runs after RouteSeoManager, so
 // setting the app name here overwrote every page's title with the app name
 // once React mounted - which is what a crawler that renders JavaScript saw.
 if (!document.documentElement.dataset.ssr && !document.documentElement.dataset.routeTitle) {
 document.title =
 lang === 'ar'
 ? 'دوايا | DAWAYA — صحتك.. بذكاء أكتر'
 : 'DAWAYA | دوايا — Your Health. Smarter.';
 }
 }, [lang]);

 const setLang = (l: Lang) => {
 try {
 localStorage.setItem('lang', l);
 } catch {
 /* ignore */
 }
 setLangState(l);
 };

 const [extraD, setExtraD] = useState<Partial<Record<Lang, Record<string, string>>>>({});
 useEffect(() => {
 if (lang === 'ar'|| lang === 'en'|| extraD[lang]) return;
 let active = true;
 void Promise.all([
 import('./i18nExtra'),
 lang === 'fr'|| lang === 'es'? import('./typesFallback') : Promise.resolve(null),
 ])
 .then(([mod, fallback]) => {
 if (!active) return;
 if (fallback) registerFallbackPhraseMaps(fallback.FR_PHRASE_MAP, fallback.ES_PHRASE_MAP);
 setExtraD(mod.EXTRA_D);
 })
 .catch(() => {});
 return () => {
 active = false;
 };
 }, [lang, extraD]);

 const t = (key: string) =>
 D[lang]?.[key] ?? extraD[lang]?.[key] ?? D.en?.[key] ?? D.ar?.[key] ?? key;
 return <LangCtx.Provider value={{ lang, setLang, t }}>{children}</LangCtx.Provider>;
}
