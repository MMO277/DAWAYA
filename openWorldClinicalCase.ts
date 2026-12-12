import { BilingualText, EquipmentId, PatientSimState } from './openWorldHospitalData';

/**
 * Patient-care loop for the Open-World Nursing Hospital.
 *
 * One case per patient: complaint → vitals → prescription → pharmacy dispensing → administration → outcome.
 * Unlike the shift missions, this loop can be played wrongly: administering before the vitals are
 * recorded, giving the wrong drug, giving a contraindicated drug, or giving a drug dispensed for a
 * different patient ends the case with a worsened patient and a debrief of what was missed.
 */

export type ClinicalPhase =
  | 'await_vitals'
  | 'await_rx'
  | 'await_dispense'
  | 'ready_to_give'
  | 'recovered'
  | 'worsened';

export type ClinicalMissKey =
  | 'no_vitals'
  | 'no_rx'
  | 'wrong_med'
  | 'contraindicated'
  | 'wrong_patient';

export interface ClinicalCaseState {
  phase: ClinicalPhase;
  vitalsAt: string | null;
  rxAcceptedAt: string | null;
  dispensedItemId: EquipmentId | null;
  administeredItemId: EquipmentId | null;
  outcome: 'none' | 'recovered' | 'worsened';
  missed: ClinicalMissKey[];
  closedAt: string | null;
  /** How many times this patient's case has been played. */
  attempt: number;
  /**
   * Which patient is currently occupying this bed/slot. 1 is the patient the
   * hospital opened with; every renewal brings in the next patient in the
   * slot's rotation, with their own complaint, order and stock.
   */
  caseSeq: number;
}

export interface ClinicalPrescription {
  medication: BilingualText;
  dose: string;
  route: BilingualText;
  note: BilingualText;
}

export interface PatientCaseIdentity {
  name: BilingualText;
  age: number;
  complaint: BilingualText;
}

export interface ClinicalCaseDef {
  patientId: string;
  /** Present on rotating cases: who is in the bed for this case. */
  identity?: PatientCaseIdentity;
  rx: ClinicalPrescription;
  correctItemId: EquipmentId;
  /** Shown at the pharmacy counter. Always contains correctItemId plus at least two decoys. */
  pharmacyStock: EquipmentId[];
  contraindicatedItemId?: EquipmentId;
  effect: {
    recovered: BilingualText;
    worsened: BilingualText;
    wrongDrug: BilingualText;
    contraindicated: BilingualText;
    tooEarly: BilingualText;
    wrongPatient: BilingualText;
  };
  teaching: {
    noVitals: BilingualText;
    noRx: BilingualText;
    wrongMed: BilingualText;
    contraindicated: BilingualText;
    wrongPatient: BilingualText;
    correct: BilingualText;
  };
}

export const CLINICAL_CASES: ClinicalCaseDef[] = [
  {
    patientId: 'patient-triage',
    rx: {
      medication: { ar: 'باراسيتامول 500 ملجم', en: 'Paracetamol 500 mg' },
      dose: '500 mg PO q6h PRN',
      route: { ar: 'عن طريق الفم (PO)', en: 'Oral (PO)' },
      note: {
        ar: 'عدوى فيروسية بسيطة: علاج الأعراض فقط، ولا حاجة لمضاد حيوي.',
        en: 'Self-limiting viral URI: symptomatic relief only, no antibiotic indicated.',
      },
    },
    correctItemId: 'eq-med-paracetamol-pkg',
    pharmacyStock: ['eq-med-paracetamol-pkg', 'eq-med-amoxicillin-pkg', 'eq-med-azithromycin-pkg'],
    effect: {
      recovered: {
        ar: 'انخفضت الحرارة وهدأ التهاب الحلق، والمريض مرتاح بدون مضاد حيوي غير ضروري.',
        en: 'Fever settled and the sore throat eased; the patient is comfortable without an unnecessary antibiotic.',
      },
      worsened: {
        ar: 'لم تتحسن الأعراض، وظهر إسهال من المضاد الحيوي غير الضروري، وحالته أصبحت أسوأ.',
        en: 'Symptoms did not improve, the unnecessary antibiotic caused diarrhoea, and the patient is worse.',
      },
      wrongDrug: {
        ar: 'الدواء المصروف لا يعالج الشكوى الفيروسية، والأعراض زادت خلال المناوبة.',
        en: 'The dispensed drug does not treat a viral illness, and the symptoms worsened during the shift.',
      },
      contraindicated: {
        ar: 'الدواء غير مناسب لهذه الحالة وأدى إلى تفاعل دوائي.',
        en: 'The drug is not appropriate here and caused an adverse reaction.',
      },
      tooEarly: {
        ar: 'أُعطي الدواء قبل تقييم المريض، فتأخر اكتشاف أن الحالة فيروسية وتدهورت حالته.',
        en: 'The drug was given before any assessment, so the viral picture was missed and the patient deteriorated.',
      },
      wrongPatient: {
        ar: 'الدواء كان مصروفاً لمريض آخر، فأُعطي لمريض غير مقصود وتدهورت حالته.',
        en: 'The drug had been dispensed for another patient and was given to the wrong person.',
      },
    },
    teaching: {
      noVitals: {
        ar: 'لا تُعطِ أي دواء قبل قياس العلامات الحيوية الخمس وتوثيقها.',
        en: 'Never give any medication before the five vital signs are measured and charted.',
      },
      noRx: {
        ar: 'لا يوجد أمر طبي معتمد لهذا المريض؛ راجع الروشتة أولاً.',
        en: 'No approved order exists for this patient; review the prescription first.',
      },
      wrongMed: {
        ar: 'المضاد الحيوي لا يعالج الزكام الفيروسي. الصحيح: باراسيتامول للأعراض فقط.',
        en: 'Antibiotics do not treat a viral cold. Correct choice: paracetamol for symptoms only.',
      },
      contraindicated: {
        ar: 'تحقق من سوار الحساسية قبل اختيار الدواء.',
        en: 'Check the allergy wristband before choosing a drug.',
      },
      wrongPatient: {
        ar: 'طابق اسم المريض ورقم السوار مع العبوة قبل الإعطاء.',
        en: 'Match the patient name and wristband to the package before administering.',
      },
      correct: {
        ar: 'قياس العلامات ← روشتة معتمدة ← صرف من الصيدلية ← إعطاء وتوثيق.',
        en: 'Vitals → approved order → pharmacy dispensing → administration and documentation.',
      },
    },
  },
  {
    patientId: 'patient-radiology',
    rx: {
      medication: { ar: 'أزيثروميسين 500 ملجم', en: 'Azithromycin 500 mg' },
      dose: '500 mg PO once daily',
      route: { ar: 'عن طريق الفم (PO)', en: 'Oral (PO)' },
      note: {
        ar: 'التهاب رئوي مجتمعي: ماكروليد بعد تقييم الأشعة وعلامات التحمل.',
        en: 'Community-acquired pneumonia: macrolide after imaging review and tolerance check.',
      },
    },
    correctItemId: 'eq-med-azithromycin-pkg',
    pharmacyStock: ['eq-med-azithromycin-pkg', 'eq-med-paracetamol-pkg', 'eq-med-amoxicillin-pkg'],
    effect: {
      recovered: {
        ar: 'انخفضت الحرارة وصار السعال أقل، وبدأ المريض يتحسن بعد الجرعة الأولى.',
        en: 'Fever came down, the cough eased, and the patient started to improve after the first dose.',
      },
      worsened: {
        ar: 'لم يتحسن التنفس وارتفعت الحرارة، والحالة تحتاج مراجعة عاجلة.',
        en: 'Breathing did not improve and fever rose; the patient needs urgent review.',
      },
      wrongDrug: {
        ar: 'الدواء المصروف لا يغطي الالتهاب الرئوي، فساءت الأعراض.',
        en: 'The dispensed drug does not cover pneumonia, and the symptoms worsened.',
      },
      contraindicated: {
        ar: 'تفاعل دوائي غير متوقع بعد إعطاء الدواء.',
        en: 'Unexpected adverse drug reaction after administration.',
      },
      tooEarly: {
        ar: 'أُعطي الدواء قبل تقييم العلامات الحيوية، فتأخر اكتشاف تدهور التنفس.',
        en: 'The drug was given before the vitals were assessed, delaying recognition of worsening breathing.',
      },
      wrongPatient: {
        ar: 'الدواء كان مصروفاً لمريض آخر، فأُعطي لمريض غير مقصود.',
        en: 'The drug had been dispensed for another patient and was given to the wrong person.',
      },
    },
    teaching: {
      noVitals: {
        ar: 'قياس العلامات الحيوية أولاً، خصوصاً SpO2 ومعدل التنفس في حالات الصدر.',
        en: 'Measure vitals first, especially SpO2 and respiratory rate in chest cases.',
      },
      noRx: {
        ar: 'الأمر الطبي يجب أن يكون معتمداً قبل الصرف.',
        en: 'The order must be approved before dispensing.',
      },
      wrongMed: {
        ar: 'المسكن لا يعالج الالتهاب الرئوي. الصحيح: أزيثروميسين حسب الروشتة.',
        en: 'An analgesic does not treat pneumonia. Correct choice: azithromycin per the order.',
      },
      contraindicated: {
        ar: 'راجع الحساسية المسجلة قبل الاختيار.',
        en: 'Check documented allergies before choosing.',
      },
      wrongPatient: {
        ar: 'طابق العبوة مع المريض قبل الإعطاء.',
        en: 'Match the package to the patient before administering.',
      },
      correct: {
        ar: 'العلامات ← الروشتة ← الصيدلية ← الإعطاء والتوثيق.',
        en: 'Vitals → order → pharmacy → administration and documentation.',
      },
    },
  },
  {
    patientId: 'patient-lab',
    rx: {
      medication: { ar: 'نيتروفورانتوين 100 ملجم', en: 'Nitrofurantoin 100 mg' },
      dose: '100 mg PO BID',
      route: { ar: 'عن طريق الفم (PO)', en: 'Oral (PO)' },
      note: {
        ar: 'التهاب مسالك بولية: نيتروفورانتوين، مع تجنب السلفا لوجود حساسية مسجلة.',
        en: 'Urinary tract infection: nitrofurantoin, avoiding sulfonamides given the documented sensitivity.',
      },
    },
    correctItemId: 'eq-med-nitrofurantoin-pkg',
    pharmacyStock: ['eq-med-nitrofurantoin-pkg', 'eq-med-amoxicillin-pkg', 'eq-med-paracetamol-pkg'],
    effect: {
      recovered: {
        ar: 'خف الألم والحرقة وانخفضت الحرارة، والعينة سُحبت قبل الجرعة كما يجب.',
        en: 'Pain and dysuria eased, fever dropped, and the specimen was collected before the dose as required.',
      },
      worsened: {
        ar: 'استمرت الحرارة والحرقة، والحالة تحتاج إعادة تقييم.',
        en: 'Fever and dysuria persisted; the patient needs reassessment.',
      },
      wrongDrug: {
        ar: 'الدواء المصروف ليس الخيار المعتمد لالتهاب المسالك في هذه الحالة.',
        en: 'The dispensed drug is not the approved choice for this urinary infection.',
      },
      contraindicated: {
        ar: 'تفاعل دوائي بعد إعطاء دواء غير مناسب.',
        en: 'Adverse reaction after an inappropriate drug.',
      },
      tooEarly: {
        ar: 'أُعطي الدواء قبل التقييم، وأثّر ذلك على قراءة العينة والحالة.',
        en: 'The drug was given before assessment, which compromised the specimen reading and the patient.',
      },
      wrongPatient: {
        ar: 'الدواء كان مصروفاً لمريض آخر.',
        en: 'The drug had been dispensed for another patient.',
      },
    },
    teaching: {
      noVitals: {
        ar: 'الحرارة والعلامات أولاً، ثم العينة، ثم الدواء.',
        en: 'Vitals first, then the specimen, then the drug.',
      },
      noRx: {
        ar: 'اعتمد الروشتة قبل الصرف.',
        en: 'Approve the order before dispensing.',
      },
      wrongMed: {
        ar: 'الصحيح: نيتروفورانتوين، مع مراعاة حساسية السلفا المسجلة.',
        en: 'Correct choice: nitrofurantoin, respecting the documented sulfa sensitivity.',
      },
      contraindicated: {
        ar: 'راجع الحساسية قبل الاختيار.',
        en: 'Check allergies before choosing.',
      },
      wrongPatient: {
        ar: 'طابق المريض مع العبوة.',
        en: 'Match the patient to the package.',
      },
      correct: {
        ar: 'العلامات ← الروشتة ← الصيدلية ← الإعطاء.',
        en: 'Vitals → order → pharmacy → administration.',
      },
    },
  },
  {
    patientId: 'patient-fatigue',
    rx: {
      medication: { ar: 'أموكسيسيلين 500 ملجم (فئة البنسلين)', en: 'Amoxicillin 500 mg (penicillin class)' },
      dose: '500 mg PO q8h',
      route: { ar: 'عن طريق الفم (PO)', en: 'Oral (PO)' },
      note: {
        ar: 'أمر مكتوب لأموكسيسيلين، لكن المريض لديه حساسية مفرطة من البنسلين: لا تُعطِه، واصرف البديل الآمن.',
        en: 'An order written for amoxicillin, but the patient has severe penicillin allergy: do not give it, dispense the safe alternative.',
      },
    },
    correctItemId: 'eq-med-azithromycin-pkg',
    contraindicatedItemId: 'eq-med-amoxicillin-pkg',
    pharmacyStock: ['eq-med-amoxicillin-pkg', 'eq-med-azithromycin-pkg', 'eq-med-paracetamol-pkg'],
    effect: {
      recovered: {
        ar: 'أُعطي البديل الآمن، واستقرت الحالة دون أي علامة حساسية.',
        en: 'The safe alternative was given; the patient stabilised with no allergic signs.',
      },
      worsened: {
        ar: 'تدهورت الحالة بعد الدواء وظهرت علامات حساسية تحتاج تدخلاً فورياً.',
        en: 'The patient deteriorated after the drug with allergic signs needing immediate intervention.',
      },
      wrongDrug: {
        ar: 'الدواء المصروف لا يعالج الالتهاب البكتيري المشتبه، والحالة ساءت.',
        en: 'The dispensed drug does not treat the suspected bacterial infection, and the patient worsened.',
      },
      contraindicated: {
        ar: 'أُعطي أموكسيسيلين لمريض حساسية بنسلين موثقة: طفح وضيق تنفس (صدمة تحسسية محاكاة).',
        en: 'Amoxicillin was given to a patient with documented penicillin allergy: rash and breathing difficulty (simulated anaphylaxis).',
      },
      tooEarly: {
        ar: 'أُعطي الدواء قبل التقييم، فتأخر رصد الحساسية وتدهورت الحالة.',
        en: 'The drug was given before assessment, so the allergy was caught late and the patient deteriorated.',
      },
      wrongPatient: {
        ar: 'الدواء كان مصروفاً لمريض آخر، فأُعطي لمريض حساس للبنسلين.',
        en: 'The drug had been dispensed for another patient and was given to a penicillin-allergic patient.',
      },
    },
    teaching: {
      noVitals: {
        ar: 'العلامات الحيوية أولاً، وقراءة سوار الحساسية قبل أي دواء.',
        en: 'Vitals first, and read the allergy wristband before any drug.',
      },
      noRx: {
        ar: 'اعتمد الأمر الطبي ووازنه مع الحساسية المسجلة.',
        en: 'Approve the order and reconcile it against the documented allergy.',
      },
      wrongMed: {
        ar: 'الصحيح: أزيثروميسين، وهو البديل الآمن لمريض حساسية البنسلين.',
        en: 'Correct choice: azithromycin, the safe alternative for penicillin allergy.',
      },
      contraindicated: {
        ar: 'الأموكسيسيلين ممنوع تماماً هنا. راجع سوار الحساسية قبل الصرف والإعطاء.',
        en: 'Amoxicillin is contraindicated here. Check the allergy wristband before dispensing and giving.',
      },
      wrongPatient: {
        ar: 'طابق العبوة مع المريض قبل الإعطاء.',
        en: 'Match the package to the patient before administering.',
      },
      correct: {
        ar: 'العلامات ← مراجعة الروشتة والحساسية ← صرف البديل الآمن ← الإعطاء والتوثيق.',
        en: 'Vitals → order and allergy review → dispense the safe alternative → administer and document.',
      },
    },
  },
  {
    patientId: 'patient-treatment',
    rx: {
      medication: { ar: 'باراسيتامول 1 جم', en: 'Paracetamol 1 g' },
      dose: '1 g PO q8h PRN',
      route: { ar: 'عن طريق الفم (PO)', en: 'Oral (PO)' },
      note: {
        ar: 'جرح سطحي: مسكن وتضميد معقم، ولا حاجة لمضاد حيوي جهازي.',
        en: 'Superficial wound: analgesia and sterile dressing, no systemic antibiotic needed.',
      },
    },
    correctItemId: 'eq-med-paracetamol-pkg',
    pharmacyStock: ['eq-med-paracetamol-pkg', 'eq-med-amoxicillin-pkg', 'eq-med-azithromycin-pkg'],
    effect: {
      recovered: {
        ar: 'خف الألم بعد المسكن، والجرح نُظّف وضُمّد دون مضاد حيوي غير ضروري.',
        en: 'Pain eased after the analgesic, and the wound was cleaned and dressed without an unnecessary antibiotic.',
      },
      worsened: {
        ar: 'الألم لم يتحسن وظهرت آثار جانبية من دواء غير ضروري.',
        en: 'Pain did not improve and the unnecessary drug caused side effects.',
      },
      wrongDrug: {
        ar: 'المضاد الحيوي غير مبرر لجرح سطحي نظيف، والحالة لم تتحسن.',
        en: 'An antibiotic is not justified for a clean superficial wound, and the patient did not improve.',
      },
      contraindicated: {
        ar: 'تفاعل دوائي بعد إعطاء دواء غير مناسب.',
        en: 'Adverse reaction after an inappropriate drug.',
      },
      tooEarly: {
        ar: 'أُعطي الدواء قبل التقييم، فتأخر تنظيف الجرح وتدهورت الحالة.',
        en: 'The drug was given before assessment, so wound care was delayed and the patient deteriorated.',
      },
      wrongPatient: {
        ar: 'الدواء كان مصروفاً لمريض آخر.',
        en: 'The drug had been dispensed for another patient.',
      },
    },
    teaching: {
      noVitals: {
        ar: 'قيّم الجرح والعلامات قبل أي دواء.',
        en: 'Assess the wound and vitals before any drug.',
      },
      noRx: {
        ar: 'اعتمد الروشتة قبل الصرف.',
        en: 'Approve the order before dispensing.',
      },
      wrongMed: {
        ar: 'الصحيح: باراسيتامول مع تضميد معقم، بلا مضاد حيوي.',
        en: 'Correct choice: paracetamol with a sterile dressing, no antibiotic.',
      },
      contraindicated: {
        ar: 'راجع الحساسية قبل الاختيار.',
        en: 'Check allergies before choosing.',
      },
      wrongPatient: {
        ar: 'طابق المريض مع العبوة.',
        en: 'Match the patient to the package.',
      },
      correct: {
        ar: 'العلامات ← الروشتة ← الصيدلية ← الإعطاء والتوثيق.',
        en: 'Vitals → order → pharmacy → administration and documentation.',
      },
    },
  },
];

/** Every sealed medication package the hospital pharmacy stocks. */
export const PHARMACY_MEDICATION_IDS: EquipmentId[] = [
  'eq-med-amoxicillin-pkg',
  'eq-med-azithromycin-pkg',
  'eq-med-paracetamol-pkg',
  'eq-med-nitrofurantoin-pkg',
];

/**
 * The next patient a slot receives once its case is finished. A slot keeps its
 * bed, room and monitors; the person in it, their complaint, their order and
 * the pharmacy stock all change, so the shift keeps producing new cases.
 */
function rotatingCase(spec: {
  slot: string;
  nameAr: string;
  nameEn: string;
  age: number;
  complaintAr: string;
  complaintEn: string;
  drugAr: string;
  drugEn: string;
  dose: string;
  noteAr: string;
  noteEn: string;
  correct: EquipmentId;
  decoys: [EquipmentId, EquipmentId];
  whyAr: string;
  whyEn: string;
}): ClinicalCaseDef {
  const name = { ar: spec.nameAr, en: spec.nameEn };
  const drug = { ar: spec.drugAr, en: spec.drugEn };
  const decoyNoteAr = 'الدواء المصروف لا يعالج الشكوى الحالية، فساءت الأعراض خلال المناوبة.';
  const decoyNoteEn = 'The dispensed drug does not treat the current complaint, and the symptoms worsened during the shift.';
  return {
    patientId: spec.slot,
    identity: {
      name,
      age: spec.age,
      complaint: { ar: spec.complaintAr, en: spec.complaintEn },
    },
    rx: {
      medication: drug,
      dose: spec.dose,
      route: { ar: 'عن طريق الفم (PO)', en: 'Oral (PO)' },
      note: { ar: spec.noteAr, en: spec.noteEn },
    },
    correctItemId: spec.correct,
    pharmacyStock: [spec.correct, spec.decoys[0], spec.decoys[1]],
    effect: {
      recovered: {
        ar: `استقرت حالة ${spec.nameAr} بعد ${spec.drugAr} بالجرعة الصحيحة، وخرج من المتابعة الحادة.`,
        en: `${spec.nameEn} settled after the correct dose of ${spec.drugEn} and is off acute observation.`,
      },
      worsened: {
        ar: `لم تتحسن حالة ${spec.nameAr} بعد الدواء الخاطئ، وتحتاج مراجعة الطبيب.`,
        en: `${spec.nameEn} did not improve after the wrong drug and needs a physician review.`,
      },
      wrongDrug: { ar: decoyNoteAr, en: decoyNoteEn },
      contraindicated: {
        ar: 'ظهر تفاعل دوائي غير متوقع بعد الإعطاء.',
        en: 'An unexpected adverse drug reaction followed administration.',
      },
      tooEarly: {
        ar: 'أُعطي الدواء قبل تقييم المريض، فتأخر اكتشاف ما يحتاجه فعلاً.',
        en: 'The drug was given before assessment, so what the patient actually needed was missed.',
      },
      wrongPatient: {
        ar: 'الدواء كان مصروفاً لمريض آخر، فأُعطي لمريض غير مقصود.',
        en: 'The drug had been dispensed for another patient and was given to the wrong person.',
      },
    },
    teaching: {
      noVitals: {
        ar: 'لا تُعطِ أي دواء قبل قياس العلامات الحيوية الخمس وتوثيقها.',
        en: 'Never give medication before the five vital signs are measured and charted.',
      },
      noRx: {
        ar: 'لا يوجد أمر طبي معتمد لهذا المريض؛ راجع الروشتة أولاً.',
        en: 'No approved order exists for this patient; review the prescription first.',
      },
      wrongMed: { ar: spec.whyAr, en: spec.whyEn },
      contraindicated: {
        ar: 'تحقق من سوار الحساسية قبل اختيار الدواء.',
        en: 'Check the allergy wristband before choosing a drug.',
      },
      wrongPatient: {
        ar: 'طابق اسم المريض ورقم السوار مع العبوة قبل الإعطاء.',
        en: 'Match the patient name and wristband to the package before administering.',
      },
      correct: {
        ar: 'العلامات ← الروشتة ← الصيدلية ← الإعطاء والتوثيق.',
        en: 'Vitals → order → pharmacy → administration and documentation.',
      },
    },
  };
}

export const CASE_ROTATIONS: Record<string, ClinicalCaseDef[]> = {
  'patient-triage': [
    rotatingCase({
      slot: 'patient-triage',
      nameAr: 'يوسف كمال',
      nameEn: 'Youssef Kamal',
      age: 22,
      complaintAr: 'التواء في الكاحل بعد مباراة، ألم وتورم بسيط بلا علامات كسر.',
      complaintEn: 'Ankle sprain after a match: pain and mild swelling, no signs of fracture.',
      drugAr: 'باراسيتامول 500 ملجم',
      drugEn: 'Paracetamol 500 mg',
      dose: '1 g PO q8h PRN (max 3 g/day)',
      noteAr: 'إصابة بسيطة: مسكّن وتضميد ضاغط ورفع الطرف. لا حاجة لمضاد حيوي.',
      noteEn: 'Simple sprain: analgesia, compression and elevation. No antibiotic needed.',
      correct: 'eq-med-paracetamol-pkg',
      decoys: ['eq-med-amoxicillin-pkg', 'eq-med-nitrofurantoin-pkg'],
      whyAr: 'الالتواء ليس عدوى. الصحيح: باراسيتامول مع تضميد ضاغط.',
      whyEn: 'A sprain is not an infection. Correct choice: paracetamol with a compression dressing.',
    }),
  ],
  'patient-radiology': [
    rotatingCase({
      slot: 'patient-radiology',
      nameAr: 'هدى سعيد',
      nameEn: 'Hoda Saeed',
      age: 68,
      complaintAr: 'حساسية بنسلين موثقة، والآن حمى وسعال مع بلغم منذ أربعة أيام.',
      complaintEn: 'Documented penicillin allergy, now febrile with a productive cough for four days.',
      drugAr: 'أزيثروميسين 500 ملجم',
      drugEn: 'Azithromycin 500 mg',
      dose: '500 mg PO once daily for 3 days',
      noteAr: 'التهاب رئوي مع حساسية بنسلين: ماكروليد بديل آمن.',
      noteEn: 'Pneumonia with penicillin allergy: a macrolide is the safe alternative.',
      correct: 'eq-med-azithromycin-pkg',
      decoys: ['eq-med-amoxicillin-pkg', 'eq-med-paracetamol-pkg'],
      whyAr: 'الأموكسيسيلين ممنوع مع حساسية البنسلين. الصحيح: أزيثروميسين.',
      whyEn: 'Amoxicillin is contraindicated with a penicillin allergy. Correct choice: azithromycin.',
    }),
  ],
  'patient-lab': [
    rotatingCase({
      slot: 'patient-lab',
      nameAr: 'كريم فؤاد',
      nameEn: 'Karim Fouad',
      age: 35,
      complaintAr: 'حرقان بولي وتكرار التبول منذ يومين، بلا حمى ولا ألم جنبي.',
      complaintEn: 'Two days of dysuria and urinary frequency, no fever and no flank pain.',
      drugAr: 'نيتروفورانتوين 100 ملجم',
      drugEn: 'Nitrofurantoin 100 mg',
      dose: '100 mg PO q12h for 5 days',
      noteAr: 'التهاب مسالك بولية سفلي غير معقد: نيتروفورانتوين.',
      noteEn: 'Uncomplicated lower urinary tract infection: nitrofurantoin.',
      correct: 'eq-med-nitrofurantoin-pkg',
      decoys: ['eq-med-azithromycin-pkg', 'eq-med-paracetamol-pkg'],
      whyAr: 'الماكروليد لا يغطي مسببات التهاب المسالك البولية. الصحيح: نيتروفورانتوين.',
      whyEn: 'A macrolide does not cover urinary pathogens. Correct choice: nitrofurantoin.',
    }),
  ],
  'patient-fatigue': [
    rotatingCase({
      slot: 'patient-fatigue',
      nameAr: 'سعاد عبد الله',
      nameEn: 'Souad Abdallah',
      age: 55,
      complaintAr: 'ألم مفصلي متنقل وحمى منخفضة، وتعب عام منذ أسبوع.',
      complaintEn: 'Migratory joint pain with low-grade fever and general fatigue for a week.',
      drugAr: 'باراسيتامول 500 ملجم',
      drugEn: 'Paracetamol 500 mg',
      dose: '500 mg PO q6h PRN',
      noteAr: 'ألم مفصلي فيروسي: مسكّن ومراقبة. لا مضاد حيوي في هذه المرحلة.',
      noteEn: 'Viral arthralgia: analgesia and observation. No antibiotic at this stage.',
      correct: 'eq-med-paracetamol-pkg',
      decoys: ['eq-med-amoxicillin-pkg', 'eq-med-azithromycin-pkg'],
      whyAr: 'ألم المفاصل الفيروسي لا يُعالج بمضاد حيوي. الصحيح: باراسيتامول.',
      whyEn: 'Viral joint pain is not treated with antibiotics. Correct choice: paracetamol.',
    }),
  ],
  'patient-treatment': [
    rotatingCase({
      slot: 'patient-treatment',
      nameAr: 'رامي نبيل',
      nameEn: 'Ramy Nabil',
      age: 30,
      complaintAr: 'جرح سطحي ملوث في اليد اليمنى، مع احمرار محدود حول الجرح.',
      complaintEn: 'A contaminated superficial wound on the right hand with limited surrounding redness.',
      drugAr: 'أموكسيسيلين 500 ملجم',
      drugEn: 'Amoxicillin 500 mg',
      dose: '500 mg PO q8h for 5 days',
      noteAr: 'جرح ملوث بلا حساسية بنسلين: أموكسيسيلين مع تنظيف الجرح.',
      noteEn: 'Contaminated wound without penicillin allergy: amoxicillin with wound cleaning.',
      correct: 'eq-med-amoxicillin-pkg',
      decoys: ['eq-med-nitrofurantoin-pkg', 'eq-med-paracetamol-pkg'],
      whyAr: 'النيتروفورانتوين لا يُستخدم لجرح جلدي. الصحيح: أموكسيسيلين.',
      whyEn: 'Nitrofurantoin is not used for a skin wound. Correct choice: amoxicillin.',
    }),
  ],
};

/** A finished case hands the slot to the next patient in its rotation. */
/**
 * Extra rotations so a slot does not show the same person twice in a shift and
 * two beds never present the same case in the same run.
 */
const EXTRA_ROTATIONS: Record<string, ClinicalCaseDef[]> = {
  'patient-triage': [
    rotatingCase({
      slot: 'patient-triage',
      nameAr: 'نورا حسن',
      nameEn: 'Noura Hassan',
      age: 34,
      complaintAr: 'صداع نصفي شديد مع غثيان ورفض للضوء منذ ساعتين.',
      complaintEn: 'Severe migraine with nausea and light sensitivity for two hours.',
      drugAr: 'باراسيتامول 500 ملجم',
      drugEn: 'Paracetamol 500 mg',
      dose: '1 g PO once, may repeat after 6h (max 3 g/day)',
      noteAr: 'نوبة صداع نصفي: مسكّن مع راحة في غرفة هادئة. لا حاجة لمضاد حيوي.',
      noteEn: 'Migraine attack: analgesia and rest in a quiet room. No antibiotic.',
      correct: 'eq-med-paracetamol-pkg',
      decoys: ['eq-med-amoxicillin-pkg', 'eq-med-azithromycin-pkg'],
      whyAr: 'الصداع النصفي ليس عدوى. الصحيح: باراسيتامول مع الراحة.',
      whyEn: 'Migraine is not an infection. Correct choice: paracetamol with rest.',
    }),
    rotatingCase({
      slot: 'patient-triage',
      nameAr: 'سامي عبد الله',
      nameEn: 'Sami Abdallah',
      age: 45,
      complaintAr: 'حرقان عند التبول وتكرار التبول منذ يومين، بلا حرارة عالية.',
      complaintEn: 'Burning on urination and frequency for two days, no high fever.',
      drugAr: 'نيتروفورانتوين 100 ملجم',
      drugEn: 'Nitrofurantoin 100 mg',
      dose: '100 mg PO twice daily for 5 days',
      noteAr: 'التهاب بولي سفلي غير معقد: نيتروفورانتوين خط أول.',
      noteEn: 'Uncomplicated lower urinary tract infection: nitrofurantoin is first line.',
      correct: 'eq-med-nitrofurantoin-pkg',
      decoys: ['eq-med-paracetamol-pkg', 'eq-med-azithromycin-pkg'],
      whyAr: 'التهاب بولي يحتاج مضاداً بكتيرياً مناسباً للجهاز البولي، لا مسكّناً فقط.',
      whyEn: 'A urinary infection needs an agent that works in the urinary tract, not just a painkiller.',
    }),
  ],
  'patient-radiology': [
    rotatingCase({
      slot: 'patient-radiology',
      nameAr: 'منى فتحي',
      nameEn: 'Mona Fathy',
      age: 29,
      complaintAr: 'جرح جراحي في البطن محمر ومتورم مع إفرازات صديدية، بلا حساسية معروفة.',
      complaintEn: 'Surgical abdominal wound red and swollen with purulent discharge; no known allergy.',
      drugAr: 'أموكسيسيلين 500 ملجم',
      drugEn: 'Amoxicillin 500 mg',
      dose: '500 mg PO three times daily for 7 days',
      noteAr: 'عدوى موضع جراحي ببكتيريا موجبة الغرام: بنسلين واسع الطيف مع العناية بالجرح.',
      noteEn: 'Surgical site infection with gram-positive cover: a broad penicillin plus wound care.',
      correct: 'eq-med-amoxicillin-pkg',
      decoys: ['eq-med-paracetamol-pkg', 'eq-med-azithromycin-pkg'],
      whyAr: 'عدوى الجرح تحتاج مضاداً حيوياً؛ مسكّن الألم وحده لا يعالج العدوى.',
      whyEn: 'A wound infection needs an antibiotic; a painkiller alone does not treat infection.',
    }),
    rotatingCase({
      slot: 'patient-radiology',
      nameAr: 'طارق سمير',
      nameEn: 'Tarek Samir',
      age: 61,
      complaintAr: 'التهاب نسيج خلوي بالساق مع حساسية بنسلين موثقة.',
      complaintEn: 'Cellulitis of the leg with a documented penicillin allergy.',
      drugAr: 'أزيثروميسين 500 ملجم',
      drugEn: 'Azithromycin 500 mg',
      dose: '500 mg PO once daily for 5 days',
      noteAr: 'التهاب نسيج خلوي مع حساسية بنسلين: ماكروليد بديل.',
      noteEn: 'Cellulitis with penicillin allergy: a macrolide alternative.',
      correct: 'eq-med-azithromycin-pkg',
      decoys: ['eq-med-amoxicillin-pkg', 'eq-med-paracetamol-pkg'],
      whyAr: 'الأموكسيسيلين ممنوع مع حساسية البنسلين الموثقة.',
      whyEn: 'Amoxicillin is contraindicated with a documented penicillin allergy.',
    }),
  ],
  'patient-lab': [
    rotatingCase({
      slot: 'patient-lab',
      nameAr: 'هالة محمود',
      nameEn: 'Hala Mahmoud',
      age: 26,
      complaintAr: 'التهاب لوزات قيحي مع حرارة، مسحة إيجابية للمكورات، بلا حساسية.',
      complaintEn: 'Purulent tonsillitis with fever, positive streptococcal swab, no allergy.',
      drugAr: 'أموكسيسيلين 500 ملجم',
      drugEn: 'Amoxicillin 500 mg',
      dose: '500 mg PO three times daily for 10 days',
      noteAr: 'التهاب لوزات بالمكورات: بنسلين هو الخط الأول لمنع الحمى الروماتيزمية.',
      noteEn: 'Streptococcal tonsillitis: penicillin is first line to prevent rheumatic fever.',
      correct: 'eq-med-amoxicillin-pkg',
      decoys: ['eq-med-paracetamol-pkg', 'eq-med-nitrofurantoin-pkg'],
      whyAr: 'المكورات تستجيب للبنسلين؛ النيتروفورانتوين للجهاز البولي فقط.',
      whyEn: 'Streptococci respond to penicillin; nitrofurantoin works in the urinary tract only.',
    }),
    rotatingCase({
      slot: 'patient-lab',
      nameAr: 'عمرو خليل',
      nameEn: 'Amr Khalil',
      age: 52,
      complaintAr: 'حرارة وألم أسفل البطن مع حرقة بول، تحليل بول إيجابي للبكتيريا.',
      complaintEn: 'Fever and lower abdominal pain with dysuria, urine dipstick positive for bacteria.',
      drugAr: 'نيتروفورانتوين 100 ملجم',
      drugEn: 'Nitrofurantoin 100 mg',
      dose: '100 mg PO twice daily for 5 days',
      noteAr: 'التهاب بولي مؤكد بالتحليل: نيتروفورانتوين حسب الدليل.',
      noteEn: 'Confirmed urinary infection: nitrofurantoin per guideline.',
      correct: 'eq-med-nitrofurantoin-pkg',
      decoys: ['eq-med-amoxicillin-pkg', 'eq-med-azithromycin-pkg'],
      whyAr: 'التحليل يؤكد عدوى بولية؛ الصحيح نيتروفورانتوين وليس ماكروليد.',
      whyEn: 'The urinalysis confirms a urinary infection; nitrofurantoin is correct, not a macrolide.',
    }),
  ],
  'patient-fatigue': [
    rotatingCase({
      slot: 'patient-fatigue',
      nameAr: 'سلمى رشاد',
      nameEn: 'Salma Rashad',
      age: 31,
      complaintAr: 'إرهاق عام وضعف منذ أسبوع مع حرقة بول خفيفة لم تُعالج.',
      complaintEn: 'A week of fatigue and weakness with mild untreated urinary burning.',
      drugAr: 'نيتروفورانتوين 100 ملجم',
      drugEn: 'Nitrofurantoin 100 mg',
      dose: '100 mg PO twice daily for 5 days',
      noteAr: 'الإرهاق هنا من التهاب بولي غير معالج: عالج السبب لا العَرَض.',
      noteEn: 'The fatigue comes from an untreated urinary infection: treat the cause, not the symptom.',
      correct: 'eq-med-nitrofurantoin-pkg',
      decoys: ['eq-med-paracetamol-pkg', 'eq-med-amoxicillin-pkg'],
      whyAr: 'المسكّن يخفي العَرَض ولا يعالج العدوى البولية المسببة للإرهاق.',
      whyEn: 'A painkiller hides the symptom without treating the urinary infection causing the fatigue.',
    }),
    rotatingCase({
      slot: 'patient-fatigue',
      nameAr: 'حسام الدين',
      nameEn: 'Hossam Eldin',
      age: 47,
      complaintAr: 'إرهاق وضيق نفس بسيط مع سعال منتج وبلغم أصفر منذ خمسة أيام، مدخن.',
      complaintEn: 'Fatigue and mild breathlessness with a productive cough and yellow sputum for five days; smoker.',
      drugAr: 'أموكسيسيلين 500 ملجم',
      drugEn: 'Amoxicillin 500 mg',
      dose: '500 mg PO three times daily for 7 days',
      noteAr: 'تفاقم مزمن في الشعب الهوائية بعدوى بكتيرية: أموكسيسيلين.',
      noteEn: 'Acute bacterial exacerbation of chronic bronchitis: amoxicillin.',
      correct: 'eq-med-amoxicillin-pkg',
      decoys: ['eq-med-paracetamol-pkg', 'eq-med-nitrofurantoin-pkg'],
      whyAr: 'البلغم القيحي يشير لعدوى بكتيرية تحتاج مضاداً، والنيتروفورانتوين لا يعمل بالرئة.',
      whyEn: 'Purulent sputum points to a bacterial infection needing an antibiotic; nitrofurantoin does not work in the lung.',
    }),
  ],
  'patient-treatment': [
    rotatingCase({
      slot: 'patient-treatment',
      nameAr: 'رانيا يوسف',
      nameEn: 'Rania Youssef',
      age: 38,
      complaintAr: 'خراج سني مع تورم في الوجه وحرارة، بلا حساسية معروفة.',
      complaintEn: 'Dental abscess with facial swelling and fever, no known allergy.',
      drugAr: 'أموكسيسيلين 500 ملجم',
      drugEn: 'Amoxicillin 500 mg',
      dose: '500 mg PO three times daily for 5 days',
      noteAr: 'خراج سني: بنسلين مع تحويل لطبيب الأسنان لتصريف الخراج.',
      noteEn: 'Dental abscess: penicillin plus dental referral for drainage.',
      correct: 'eq-med-amoxicillin-pkg',
      decoys: ['eq-med-paracetamol-pkg', 'eq-med-azithromycin-pkg'],
      whyAr: 'الخراج عدوى بكتيرية تحتاج مضاداً حيوياً مع تصريف، لا مسكّناً فقط.',
      whyEn: 'An abscess is a bacterial infection needing an antibiotic plus drainage, not just a painkiller.',
    }),
    rotatingCase({
      slot: 'patient-treatment',
      nameAr: 'مصطفى نبيل',
      nameEn: 'Mostafa Nabil',
      age: 24,
      complaintAr: 'حرارة وحرقة بول مع حساسية بنسلين موثقة على السوار.',
      complaintEn: 'Fever and urinary burning with a documented penicillin allergy on the wristband.',
      drugAr: 'نيتروفورانتوين 100 ملجم',
      drugEn: 'Nitrofurantoin 100 mg',
      dose: '100 mg PO twice daily for 5 days',
      noteAr: 'التهاب بولي مع حساسية بنسلين: نيتروفورانتوين بديل آمن.',
      noteEn: 'Urinary infection with penicillin allergy: nitrofurantoin is the safe choice.',
      correct: 'eq-med-nitrofurantoin-pkg',
      decoys: ['eq-med-amoxicillin-pkg', 'eq-med-azithromycin-pkg'],
      whyAr: 'الأموكسيسيلين ممنوع مع حساسية البنسلين، والأزيثروميسين لا يغطي الجهاز البولي.',
      whyEn: 'Amoxicillin is contraindicated with penicillin allergy, and azithromycin does not cover the urinary tract.',
    }),
  ],
};

for (const [slot, list] of Object.entries(EXTRA_ROTATIONS)) {
  CASE_ROTATIONS[slot] = [...(CASE_ROTATIONS[slot] || []), ...list];
}

export function renewClinicalCase(prev: ClinicalCaseState | undefined): ClinicalCaseState {
  const fresh = createDefaultClinicalCaseState();
  return { ...fresh, caseSeq: (prev?.caseSeq || 1) + 1 };
}

export function getClinicalCase(patientId: string, caseSeq = 1): ClinicalCaseDef | null {
  const base = CLINICAL_CASES.find((c) => c.patientId === patientId);
  if (!base) return null;
  const rotation = [base, ...(CASE_ROTATIONS[patientId] || [])];
  const index = (Math.max(1, Math.floor(caseSeq)) - 1) % rotation.length;
  return rotation[index];
}

/** The patient standing in a slot right now: a rotating case's own patient, or the original. */
export function casePatientIdentity(
  fallback: { name: BilingualText; age: number; presentingComplaint: BilingualText },
  def: ClinicalCaseDef | null,
): PatientCaseIdentity {
  if (def?.identity) return def.identity;
  return { name: fallback.name, age: fallback.age, complaint: fallback.presentingComplaint };
}

export function createDefaultClinicalCaseState(): ClinicalCaseState {
  return {
    phase: 'await_vitals',
    vitalsAt: null,
    rxAcceptedAt: null,
    dispensedItemId: null,
    administeredItemId: null,
    outcome: 'none',
    missed: [],
    closedAt: null,
    attempt: 1,
    caseSeq: 1,
  };
}

export function createDefaultClinicalCases(): Record<string, ClinicalCaseState> {
  const out: Record<string, ClinicalCaseState> = {};
  for (const c of CLINICAL_CASES) out[c.patientId] = createDefaultClinicalCaseState();
  return out;
}

const PHASE_RANK: Record<ClinicalPhase, number> = {
  await_vitals: 0,
  await_rx: 1,
  await_dispense: 2,
  ready_to_give: 3,
  recovered: 4,
  worsened: 4,
};

export function isCaseClosed(state: ClinicalCaseState | undefined): boolean {
  return Boolean(state && (state.outcome === 'recovered' || state.outcome === 'worsened'));
}

export function casePhaseLabelAr(phase: ClinicalPhase): string {
  switch (phase) {
    case 'await_vitals':
      return 'بانتظار قياس العلامات الحيوية';
    case 'await_rx':
      return 'بانتظار اعتماد الروشتة';
    case 'await_dispense':
      return 'بانتظار صرف الدواء من الصيدلية';
    case 'ready_to_give':
      return 'الدواء في يدك — عُد للمريض وأعطه';
    case 'recovered':
      return 'انتهت الحالة: تحسّن المريض';
    case 'worsened':
      return 'انتهت الحالة: تدهور المريض';
  }
}

export interface AdministrationInput {
  def: ClinicalCaseDef;
  state: ClinicalCaseState;
  patientState: PatientSimState;
  itemId: EquipmentId;
  /** True when the package was dispensed for a different patient in this shift. */
  dispensedForAnotherPatient: boolean;
}

export interface AdministrationResult {
  outcome: 'recovered' | 'worsened';
  missed: ClinicalMissKey[];
  outcomeText: BilingualText;
}

/**
 * The single decision point of the loop. Every path is allowed; the debrief explains the consequence.
 */
export function evaluateAdministration({
  def,
  state,
  patientState,
  itemId,
  dispensedForAnotherPatient,
}: AdministrationInput): AdministrationResult {
  const missed: ClinicalMissKey[] = [];

  if (!patientState.vitalsMeasured) missed.push('no_vitals');
  if (!state.rxAcceptedAt) missed.push('no_rx');
  if (dispensedForAnotherPatient) missed.push('wrong_patient');

  if (missed.includes('no_vitals')) {
    return { outcome: 'worsened', missed, outcomeText: def.effect.tooEarly };
  }
  if (missed.includes('wrong_patient')) {
    return { outcome: 'worsened', missed, outcomeText: def.effect.wrongPatient };
  }
  if (def.contraindicatedItemId && itemId === def.contraindicatedItemId) {
    missed.push('contraindicated');
    return { outcome: 'worsened', missed, outcomeText: def.effect.contraindicated };
  }
  if (itemId !== def.correctItemId) {
    missed.push('wrong_med');
    return { outcome: 'worsened', missed, outcomeText: def.effect.wrongDrug };
  }
  if (missed.includes('no_rx')) {
    return { outcome: 'worsened', missed, outcomeText: def.effect.tooEarly };
  }
  return { outcome: 'recovered', missed, outcomeText: def.effect.recovered };
}

export function missTeaching(def: ClinicalCaseDef, key: ClinicalMissKey): BilingualText {
  switch (key) {
    case 'no_vitals':
      return def.teaching.noVitals;
    case 'no_rx':
      return def.teaching.noRx;
    case 'wrong_med':
      return def.teaching.wrongMed;
    case 'contraindicated':
      return def.teaching.contraindicated;
    case 'wrong_patient':
      return def.teaching.wrongPatient;
  }
}

export function sanitizeClinicalCases(raw: unknown): Record<string, ClinicalCaseState> {
  const base = createDefaultClinicalCases();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  for (const patientId of Object.keys(base)) {
    const saved = obj[patientId];
    if (!saved || typeof saved !== 'object') continue;
    const s = saved as Record<string, unknown>;
    const phase = (
      typeof s.phase === 'string' && s.phase in PHASE_RANK ? s.phase : base[patientId].phase
    ) as ClinicalPhase;
    const outcome =
      s.outcome === 'recovered' || s.outcome === 'worsened' ? s.outcome : 'none';
    base[patientId] = {
      phase,
      vitalsAt: typeof s.vitalsAt === 'string' ? s.vitalsAt : null,
      rxAcceptedAt: typeof s.rxAcceptedAt === 'string' ? s.rxAcceptedAt : null,
      dispensedItemId:
        typeof s.dispensedItemId === 'string' ? (s.dispensedItemId as EquipmentId) : null,
      administeredItemId:
        typeof s.administeredItemId === 'string'
          ? (s.administeredItemId as EquipmentId)
          : null,
      outcome,
      missed: Array.isArray(s.missed)
        ? (s.missed.filter(
            (m): m is ClinicalMissKey =>
              m === 'no_vitals' ||
              m === 'no_rx' ||
              m === 'wrong_med' ||
              m === 'contraindicated' ||
              m === 'wrong_patient',
          ) as ClinicalMissKey[])
        : [],
      closedAt: typeof s.closedAt === 'string' ? s.closedAt : null,
      attempt: typeof s.attempt === 'number' && Number.isFinite(s.attempt) ? s.attempt : 1,
      caseSeq: typeof s.caseSeq === 'number' && Number.isFinite(s.caseSeq) && s.caseSeq > 0
        ? Math.floor(s.caseSeq)
        : 1,
    };
  }
  return base;
}

/** Picks the more advanced of two saved case states, so a stale device cannot roll a case back. */
export function mergeClinicalCases(
  a: Record<string, ClinicalCaseState>,
  b: Record<string, ClinicalCaseState>,
): Record<string, ClinicalCaseState> {
  const out: Record<string, ClinicalCaseState> = {};
  const ids = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const id of ids) {
    const left = a[id];
    const right = b[id];
    if (!left) {
      out[id] = right;
      continue;
    }
    if (!right) {
      out[id] = left;
      continue;
    }
    const rankLeft = PHASE_RANK[left.phase] ?? 0;
    const rankRight = PHASE_RANK[right.phase] ?? 0;
    const picked = rankRight > rankLeft ? right : left;
    out[id] = {
      ...picked,
      caseSeq: Math.max(left.caseSeq || 1, right.caseSeq || 1),
    };
  }
  return out;
}
