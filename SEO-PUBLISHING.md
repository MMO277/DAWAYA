# نشر دوايا وجوجل

كل `npm run build` بيشغّل `prebuild` تلقائيًا: بيجدد `public/data/ssr/` من أحدث chunks الأدوية، وبعدين بيجدد `public/sitemap-medicines.xml` بتاريخ `lastmod` الحقيقي من سجل الدواء. كده أي دفعة تصحيح أدوية بتتنشر، نسخة جوجل والسايت ماب بيتجددوا معاها في نفس النشر، ومش محتاجين خطوة يدوية منفصلة.

للتجديد اليدوي من غير بناء: `npm run seo:refresh`.

بعد نشر كبير: في Google Search Console أعد تقديم `sitemap.xml` و`sitemap-medicines.xml`، واطلب فهرسة الرئيسية وصفحة دواء مهمة، وراجع أسباب استبعاد الصفحات.
