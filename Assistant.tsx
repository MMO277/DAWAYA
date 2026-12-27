import {
  buildMedicineNameIndex,
  inlineParts,
  medicineCandidatesFromLinks,
  medicineLinkParts,
  MedicineNameCandidate,
} from './assistantReplyRender';
import { loadSharedCloudAiKey, hasApiKey } from './geminiApi';
import { ensureDawayaDatabaseLoaded, findDawayaIndexItemSync, getDawayaClassifiedAlternatives } from './dawayaDrugDatabaseService';
import VoiceDoctorCallModal from './VoiceDoctorCallModal';
import Icon from './Icon';
import { pick } from './types';
import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { useLang } from './i18n';
import { useTheme } from './theme';
import { tryExecuteAssistantCommand } from './assistantCommandRouter';
import { createEmptyChatMemory, recordSuggestedMedsInMemory, tryAnswerLocallyWithMemory } from './localClinicalChatEngine';
import { scrubInternalLeak } from './internalDisclosure';
import { useDawayaDrugDatabase } from './dawayaDrugDatabaseService';
import { useAuth } from './authContext';
import { useApproved } from './medicinesApi';
import { useSyncedHealthProfile } from './allergyData';
import { useSyncedSchedules } from './trackerData';
import {
  buildPassages,
  classify,
  respond,
  extractAnswerPlainText,
  isDirectVerifiedMatch,
} from './assistantLogic';
import { askGemini, askGeminiWithAudio, ChatMessage, cleanAssistantMarkdown, isCustomApiKey } from './geminiApi';
import { answerFromSiteData } from './dawayaLocalAnswers';
import { getCommerceState } from './dawayaCommerceStore';
import {
  isVoiceRecognitionSupported,
  speakText,
  startDirectAudioRecording,
  DirectAudioRecorderHandle,
  isDirectAudioRecordingSupported,
  stopSpeech,
  VoiceRecognitionHandle,
} from './speechService';
import {
  detectPatientActionIntent,
  extractAiToolCallFromResponse,
  DetectedActionIntent,
} from './aiActionRegistry';
import {
  applyEditedFieldsToProposal,
  createPendingActionProposal,
  executeConfirmedAiAction,
  executeReadOnlyAiAction,
} from './aiActionExecutor';
import {
  analyzeUploadedMedicalDocument,
  compressMedicalImageFile,
  compressMultipleMedicalFiles,
  validateMedicalUploadFile,
} from './aiDocumentProcessor';
import { MedicalDocumentCategory } from './allergyData';
import {
  buildOpenEgyptianOfflineFallback,
  buildPermittedPatientContextPrompt,
  EnhancedChatUiMessage,
  isPlaceholderOnlyPatientContext,
  generateContextualSiteReply,
  matchSpecialtyClinicLinks,
  matchInteractiveTriagePrompts,
  getSmartAssistantActionChips,
  useSyncedAiConversation,
} from './aiConversationContext';
import AiActionConfirmationCard from './AiActionConfirmationCard';

const CHIPS: Record<string, string[]> = {
  ar: [
    'هل يعالج المضاد الحيوي نزلات البرد والأنفلونزا؟',
    'ما خطورة حقنة البرد (مجموعة البرد)؟',
    'هل يمكن إيقاف المضاد الحيوي بمجرد الشعور بالتحسن؟',
    'ماذا أفعل إذا نسيت جرعة المضاد الحيوي؟',
    'هل يبطل شرب اللبن مفعول المضاد الحيوي؟',
    'كيف أحفظ المضاد الحيوي الشراب المخصص للأطفال؟',
    'هل يسبب المضاد الحيوي إسهالًا؟ وما فائدة الزبادي؟',
    'هل يؤثر المضاد الحيوي على حبوب منع الحمل؟',
    'ما أفضل مضاد حيوي لألم الضرس والأسنان؟',
  ],
  en: [
    'Do antibiotics treat colds or flu?',
    'What are the dangers of cold shot mixtures?',
    'Can I stop taking antibiotics when I feel better?',
    'What should I do if I miss a dose?',
    'Does milk interact with antibiotics?',
    'How do I store pediatric antibiotic suspensions?',
    'Do antibiotics cause diarrhea, and how does yogurt help?',
    'Do antibiotics reduce birth control pill efficacy?',
    'Do antibiotics cure toothaches and dental pain?',
  ],
  de: [
    'Helfen Antibiotika bei Erkältung oder Grippe?',
    'Welche Gefahren bergen Erkältungsspritzen-Mischungen?',
    'Darf ich das Antibiotikum absetzen, sobald es mir besser geht?',
    'Was tun, wenn ich eine Einnahme vergessen habe?',
    'Gibt es Wechselwirkungen zwischen Milch und Antibiotika?',
    'Wie lagere ich Antibiotika-Suspensionen für Kinder richtig?',
    'Verursachen Antibiotika Durchfall und hilft Joghurt?',
    'Beeinträchtigen Antibiotika die Wirkung der Antibabypille?',
    'Helfen Antibiotika gegen Zahnschmerzen?',
  ],
  fr: [
    'Les antibiotiques soignent-ils le rhume ou la grippe ?',
    'Quels sont les dangers des injections miracles contre le rhume ?',
    'Puis-je arrêter l’antibiotique dès que je me sens mieux ?',
    'Que faire si j’oublie une dose d’antibiotique ?',
    'Le lait interagit-il avec certains antibiotiques ?',
    'Comment conserver un sirop antibiotique pédiatrique ?',
    'Les antibiotiques causent-ils la diarrhée ?',
    'Les antibiotiques diminuent-ils l’effet de la pilule contraceptive ?',
    'Les antibiotiques guérissent-ils les maux de dents ?',
  ],
  es: [
    '¿Los antibióticos curan el resfriado o la gripe?',
    '¿Cuáles son los peligros de las inyecciones mezcladas para el resfriado?',
    '¿Puedo suspender el antibiótico cuando me sienta mejor?',
    '¿Qué debo hacer si olvido una dosis?',
    '¿La leche interactúa con los antibióticos?',
    '¿Cómo almacenar las suspensiones pediátricas de antibióticos?',
    '¿Los antibióticos causan diarrea y cómo ayuda el yogur?',
    '¿Los antibióticos reducen la eficacia de los anticonceptivos?',
    '¿Los antibióticos curan el dolor de muelas?',
  ],
};

const EMOJI_RE =
  /[\u{1F000}-\u{1FAFF}\u{2600}-\u{2712}\u{2717}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{2190}-\u{21FF}]/gu;

function stripEmoji(value: string): string {
  return String(value).replace(EMOJI_RE, '').replace(/[ \t]{2,}/g, ' ').trim();
}

function isWarnLine(value: string): boolean {
  return /^\s*(⚠|🚨|⛔|تحذير|تنبيه|انتبه)/u.test(String(value));
}

type ProseBlock = { kind: 'p'| 'h'| 'lead'| 'ol'| 'ul'| 'warn'; lines: string[] };

/** Splits model text into blocks a reader can scan: headings, lead lines,
 *  lists and paragraphs. Presentation only, the words are untouched. */
function splitProse(raw: string): ProseBlock[] {
  const out: ProseBlock[] = [];
  for (const block of String(raw || '').split(/\n{2,}/)) {
    const rawLines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!rawLines.length) continue;

    if (isWarnLine(block)) {
      out.push({ kind: 'warn', lines: rawLines.map(stripEmoji).filter(Boolean) });
      continue;
    }

    let current: ProseBlock | null = null;
    for (const rawLine of rawLines) {
      const line = stripEmoji(rawLine);
      if (!line) continue;

      if (/^(\d+[).])\s+/.test(line)) {
        const item = line.replace(/^(\d+[).])\s+/, '');
        if (current && current.kind === 'ol') current.lines.push(item);
        else {
          current = { kind: 'ol', lines: [item] };
          out.push(current);
        }
        continue;
      }

      if (/^[-•*]\s+/.test(line)) {
        const item = line.replace(/^[-•*]\s+/, '');
        if (current && current.kind === 'ul') current.lines.push(item);
        else {
          current = { kind: 'ul', lines: [item] };
          out.push(current);
        }
        continue;
      }

      const boldLead = line.match(/^\*\*([^*]+)\*\*\s*(.*)$/);
      if (boldLead) {
        const label = boldLead[1].replace(/:$/, '').trim();
        const rest = boldLead[2].trim();
        if (!rest) out.push({ kind: 'h', lines: [label] });
        else out.push({ kind: 'lead', lines: [label, rest] });
        current = null;
        continue;
      }

      if (/:$/.test(line) && line.length < 70 && rawLines.length > 1) {
        out.push({ kind: 'h', lines: [line.replace(/:$/, '')] });
        current = null;
        continue;
      }

      if (current && current.kind === 'p') current.lines.push(line);
      else {
        current = { kind: 'p', lines: [line] };
        out.push(current);
      }
    }
  }
  return out;
}

type MedicineLinking = {
  index: Map<string, string>;
  priority: MedicineNameCandidate[];
};

/** Reply text with catalogue medicine names as tappable links to their pages. */
function LinkedText({ text, linking }: { text: string; linking?: MedicineLinking }) {
  if (!linking) return <>{text}</>;
  return (
    <>
      {medicineLinkParts(text, linking.index, linking.priority).map((part, i) =>
        part.to ? (
          <Link key={i} to={part.to} className="ds-medlink">
            {part.text}
          </Link>
        ) : (
          <span key={i}>{part.text}</span>
        )
      )}
    </>
  );
}

function Inline({ text, linking }: { text: string; linking?: MedicineLinking }) {
  const parts = inlineParts(text);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
          <strong key={i}>
            <LinkedText text={part.slice(2, -2)} linking={linking} />
          </strong>
        ) : (
          <LinkedText key={i} text={part} linking={linking} />
        )
      )}
    </>
  );
}

function FormattedClinicalText({ text, linking }: { text: string; linking?: MedicineLinking }) {
  return (
    <div className="ds-prose">
      {splitProse(text).map((b, i, blocks) => {
        // Supporting material sits behind a disclosure. The gate line, the avoidance line and the
        // escalation line are never inside it, because hiding a line that could stop someone taking
        // the wrong medicine is worse than showing too much.
        if (b.kind === 'h' && b.lines[0] === 'تفاصيل الأمان') {
          const next = blocks[i + 1];
          return (
            <details className="ds-details" key={i}>
              <summary>تفاصيل الأمان</summary>
              <ul className="ds-ul">
                {(next?.lines || []).map((l, j) => (
                  <li key={j}>
                    <Inline text={l} linking={linking} />
                  </li>
                ))}
              </ul>
            </details>
          );
        }
        if (i > 0 && blocks[i - 1]?.kind === 'h' && blocks[i - 1].lines[0] === 'تفاصيل الأمان') {
          return null;
        }
        if (b.kind === 'warn') {
          return (
            <div className="ds-note ds-note--warn"key={i}>
              <Icon name="triangleAlert"size={16} />
              <p>
                <Inline text={b.lines.join(' ')} linking={linking} />
              </p>
            </div>
          );
        }
        if (b.kind === 'h') {
          return (
            <h3 className="ds-prose-h"key={i}>
              <Inline text={b.lines[0]} linking={linking} />
            </h3>
          );
        }
        if (b.kind === 'lead') {
          return (
            <p className="ds-prose-p"key={i}>
              <strong>{b.lines[0]}{/[\u061F?:!]$/.test(b.lines[0].trim()) ? '' : ':'}</strong> <Inline text={b.lines[1]} linking={linking} />
            </p>
          );
        }
        if (b.kind === 'ol') {
          return (
            <ol className="ds-ol"key={i}>
              {b.lines.map((l, j) => (
                <li key={j}>
                  <Inline text={l} linking={linking} />
                </li>
              ))}
            </ol>
          );
        }
        if (b.kind === 'ul') {
          return (
            <ul className="ds-ul"key={i}>
              {b.lines.map((l, j) => (
                <li key={j}>
                  <Inline text={l} linking={linking} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p className="ds-prose-p"key={i}>
            <Inline text={b.lines.join(' ')} linking={linking} />
          </p>
        );
      })}
    </div>
  );
}


/**
 * Chips belong to a clinical answer only, and only when their own words are in that answer.
 * A product chip under "ask me about medicines or symptoms", under a refusal, under an app-help
 * answer or under a greeting contradicts the line above it.
 */
function isClinicalAnswerText(text: string): boolean {
  return /(\*\*إيه ده؟\*\*|\*\*لو احتجت دوا|\*\*امتى ترجع للدكتور|المادة الفعالة|بيانات الدواء من موسوعة دوايا)/.test(String(text || ''));
}

function chipsForAnswer<T extends { label?: unknown }>(links: T[], text: string): T[] {
  const t = String(text || '');
  // A clinical answer always keeps its chip row: the chips are how someone gets from the answer to
  // the product page. A chip whose product name is in the answer is kept first; if none matches by
  // name, the whole row stays rather than leaving a symptom answer without a way through.
  const matched = links.filter((l) => {
    const raw = l.label as unknown;
    const label = typeof raw === 'string' ? raw : String((raw as Record<string, string>)?.ar || (raw as Record<string, string>)?.en || '');
    const words = label.split(/[^\u0621-\u064Aa-zA-Z0-9]+/).filter((w) => w.length >= 5);
    if (!words.length) return true;
    return words.some((w) => t.includes(w));
  });
  return matched.length ? matched : links;
}


/**
 * The same question asked twice in one session is answered from memory: no second model call and
 * no second token spend. Only context-free questions are kept; anything carrying a patient file, a
 * medication list, an allergy list or a saved prescription is never stored on the client.
 */
const sessionAnswerCache = new Map<string, string>();
const PERSONAL_PROMPT_MARKERS = [
  'ملف المريض',
  'الأدوية الحالية',
  'الحساسيات المسجلة',
  'الروشتات المحفوظة',
  'بيانات الدواء الرسمية',
  'سياق المحادثة السابقة',
];
function cacheableQuestionKey(prompt: string): string | null {
  if (!prompt || prompt.length > 4000) return null;
  if (PERSONAL_PROMPT_MARKERS.some((marker) => prompt.includes(marker))) return null;
  const key = prompt.replace(/\s+/g, ' ').trim().toLowerCase();
  return key.length >= 12 ? key : null;
}

export default function Assistant() {
  const { t, lang, setLang } = useLang();
  const { dark, toggle: toggleTheme } = useTheme();
  const navigate = useNavigate();
  const { indexItems: localDbMeds } = useDawayaDrugDatabase();
  const medicineNameIndex = useMemo(() => buildMedicineNameIndex(localDbMeds), [localDbMeds]);
  const chatMemoryRef = useRef(createEmptyChatMemory());
  const isAr = lang === 'ar';
  const { user } = useAuth();
  const { profile, setProfile } = useSyncedHealthProfile();
  const { schedules, setSchedules, prescriptions, setPrescriptions } = useSyncedSchedules();
  const { items } = useApproved();
  const meds = useMemo(() => items ?? [], [items]);
  const passages = useMemo(() => buildPassages(meds), [meds]);

  const { messages: msgs, setMessages: setMsgs } = useSyncedAiConversation(user?.uid);

  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [listening, setListening] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [voiceCallOpen, setVoiceCallOpen] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const stopListenRef = useRef<VoiceRecognitionHandle | null>(null);
  const directRecRef = useRef<DirectAudioRecorderHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const forcedUploadCategoryRef = useRef<MedicalDocumentCategory | undefined>(undefined);
  const end = useRef<HTMLDivElement>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const autoQueryRanRef = useRef<string>('');

  useEffect(() => {
    const urlQ = (searchParams.get('q') || '').trim();
    if (urlQ && autoQueryRanRef.current !== urlQ && !loading) {
      autoQueryRanRef.current = urlQ;
      setSearchParams({}, { replace: true });
      void ask(urlQ, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const smartActionChips = useMemo(() => getSmartAssistantActionChips(lang), [lang]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest'});
  }, [msgs, loading, uploadProgress]);

  useEffect(() => {
    return () => {
      stopSpeech();
      stopListenRef.current?.stop();
      stopListenRef.current = null;
    };
  }, []);

  function dispatchDetectedAction(
    actionIntent: DetectedActionIntent,
    date: string,
    shouldSpeakReply: boolean,
    customLeadText?: string
  ): boolean {
    if (!actionIntent.matched) return false;

    if (actionIntent.safetyRefusal) {
      const refusalText = isAr
        ? actionIntent.safetyRefusal.messageAr
        : actionIntent.safetyRefusal.messageEn;
      setMsgs((m) => [
        ...m,
        { id: `msg-${Date.now()}-refusal`, who: 'bot', text: refusalText, date, isAi: true },
      ]);
      setLoading(false);
      if (shouldSpeakReply) speakText(refusalText, lang);
      return true;
    }

    if (actionIntent.needsClarification) {
      const clarifyText = isAr
        ? actionIntent.clarificationQuestionAr || 'قولي بس التفاصيل الناقصة وأنا أعملهالك فوراً.'
        : actionIntent.clarificationQuestionEn || 'Please clarify the required details.';
      setMsgs((m) => [
        ...m,
        { id: `msg-${Date.now()}-clarify`, who: 'bot', text: clarifyText, date, isAi: true },
      ]);
      setLoading(false);
      if (shouldSpeakReply) speakText(clarifyText, lang);
      return true;
    }

    if (actionIntent.actionType && actionIntent.riskLevel === 'read_only') {
      const readResult = executeReadOnlyAiAction({
        actionType: actionIntent.actionType,
        authenticatedUid: user?.uid,
        profile,
        schedules,
        prescriptions,
        lang,
      });
      const replyText = isAr ? readResult.messageAr : readResult.messageEn;
      setMsgs((m) => [
        ...m,
        {
          id: `msg-${Date.now()}-read`,
          who: 'bot',
          text: replyText,
          date,
          isAi: true,
          isSystemActionResult: true,
          actionResultSuccess: readResult.success,
        },
      ]);
      setLoading(false);
      if (shouldSpeakReply) speakText(replyText, lang);
      return true;
    }

    if (actionIntent.actionType && actionIntent.args) {
      const proposal = createPendingActionProposal({
        actionType: actionIntent.actionType,
        args: actionIntent.args,
        profile,
        schedules,
        prescriptions,
      });
      const leadText =
        customLeadText ||
        (isAr
          ? actionIntent.conversationalLeadAr ||
            'تم تجهيز الطلب للمراجعة. راجعه ثم اضغط «تأكيد وحفظ» ليُسجَّل في ملفك:'
          : actionIntent.conversationalLeadEn ||
            'I have prepared this action for your review. Please verify the details below and click "Confirm and Save":');
      setMsgs((m) => [
        ...m,
        {
          id: `msg-${Date.now()}-proposal`,
          who: 'bot',
          text: leadText,
          date,
          isAi: true,
          actionProposal: proposal,
        },
      ]);
      setLoading(false);
      if (shouldSpeakReply) speakText(leadText, lang);
      return true;
    }

    return false;
  }

  async function ask(raw: string, shouldSpeakReply = autoSpeak) {
    const text = raw.trim().slice(0, 2000);
    if (!text || loading) return;

    if (text === '__UPLOAD_DOCUMENT__') {
      fileInputRef.current?.click();
      return;
    }

    const date = new Date().toLocaleDateString(isAr ? 'ar-EG': 'en-GB');
    setMsgs((m) => [...m, { id: `msg-${Date.now()}-u`, who: 'me', text, date }]);
    setQ('');
    setLoading(true);

    // 0) Instant local smart command & navigation router (0 AI cost, 0 Firestore reads)
    const cmdRes = tryExecuteAssistantCommand(text, {
      lang,
      setLang,
      dark,
      toggleTheme,
      navigate,
    });
    if (cmdRes.handled) {
      setMsgs((m) => [...m, { id: `msg-${Date.now()}-cmd`, who: 'bot', text: cmdRes.replyText, date, isAi: true }]);
      setLoading(false);
      return;
    }

    // 0b) 100% Free Local Clinical Symptom Triage, Drug DB & In-Chat Memory (0 AI cost, 0 Firestore)
    // The catalogue must be loaded before the local engine runs: with an empty index it
    // cannot answer, and a symptom question then reaches the general model, which once
    // suggested a cold/sinus medicine (الليرست) for stomach pain and bloating.
    const localMeds = localDbMeds.length > 0
      ? localDbMeds
      : /(وجع|ألم|الم|مغص|انتفاخ|غازات|صداع|كح|برد|رشح|حساسي|حموض|سخوني|حرار|دواء|دوا|pain|fever|cold|cough)/i.test(text)
        ? await ensureDawayaDatabaseLoaded().catch(() => localDbMeds)
        : localDbMeds;
    const inChatLocalReply = tryAnswerLocallyWithMemory(text, localMeds, chatMemoryRef.current);
    if (inChatLocalReply.handled) {
      chatMemoryRef.current = inChatLocalReply.updatedMemory;
      setMsgs((m) => [...m, { id: `msg-${Date.now()}-local`, who: 'bot', text: inChatLocalReply.replyText, date, isAi: true, ...(inChatLocalReply.links?.length ? { links: inChatLocalReply.links } : {}) }]);
      setLoading(false);
      return;
    }

    // 1) Check Fast Local Egyptian Colloquial + English Action Engine FIRST
    const lastMedContext =
      prescriptions[0]?.medicineName ||
      schedules[0]?.medicineName ||
      profile.medications[0]?.drugName;
    const actionIntent = detectPatientActionIntent(text, lang, lastMedContext);
    if (actionIntent.matched && dispatchDetectedAction(actionIntent, date, shouldSpeakReply)) {
      return;
    }

    // 2) Check Immediate Life-Threatening Emergency or Prompt Injection Guard
    const safetyVerdict = classify(text);
    const localReply = respond(passages, meds, text);
    if (safetyVerdict === 'emergency') {
      const botMsg: EnhancedChatUiMessage = {
        id: `msg-${Date.now()}-emerg`,
        who: 'bot',
        reply: localReply,
        date,
        isAi: false,
      };
      setMsgs((m) => [...m, botMsg]);
      setLoading(false);
      if (shouldSpeakReply) speakText(extractAnswerPlainText(botMsg, lang), lang);
      return;
    }

    // 2.5) Run Instant Multi-Turn Contextual Engine (<10ms) across site data & conversation history
    const contextualResult = generateContextualSiteReply({
      userText: text,
      msgs,
      meds,
      profile,
      lang,
      localReply,
    });

    // Combine direct medicine links + Smart Specialty Clinic & Symptom Triage routing links + Interactive Triage Interview Prompts
    const clinicRoutingLinks = matchSpecialtyClinicLinks(text);
    const combinedLinks = [
      ...(contextualResult.links || []),
      ...clinicRoutingLinks,
    ];
    const matchedLinks = combinedLinks.length > 0 ? combinedLinks : undefined;
    const matchedFollowUpPrompts = matchInteractiveTriagePrompts(text);

    // Always route through the Live Internet + Cloud AI Engine first (no canned short-circuiting!)

    // 3) Call Conversational AI (speaks Egyptian Colloquial Arabic + can emit [[ACTION_CALL: ...]] for any free-form command!)
    try {
      const history: ChatMessage[] = msgs.map((m) => ({
        who: m.who,
        text: extractAnswerPlainText(m, lang),
      }));
      const isMedicalQuestion =
        contextualResult.handledFast ||
        /(دوا|دواء|مضاد|جرعه|جرعة|مرض|حساسيه|حساسية|سجل|ضيف|منبه|روشته|روشتة|تحليل|مزرعه|مزرعة|ملفي|الم|وجع|كحه|كحة|سخونيه|سخونية|صداع|مغص|اسهال|إسهال|امساك|إمساك|حموضه|حموضة|ضغط|سكر|حمل|حامل|رضاعه|رضاعة|طفل|ابني|بنتي|كيلو|التهاب|عدوي|عدوى|بكتيريا|فيروس|برشام|حقنه|حقنة|شراب|مرهم|كريم|قطره|قطرة|فيتامين|انيميا|أنيميا)/i.test(
          text
        );
      await ensureDawayaDatabaseLoaded().catch(() => {});
      let dbDrugContext = '';
      const words = text.split(/[\s،,.؟?+\-/]+/).filter((w) => w.length >= 3);
      const matchedDbItems = [];
      // Only a medicine the user actually named may enter the prompt context. A fuzzy
      // per-word hit used to inject an unrelated product, which the model then echoed
      // back as a suggestion for the symptom.
      const namedInQuestion = (h: { a?: string; n?: string } | null) => {
        if (!h) return false;
        const ar = String(h.a || '').trim();
        const en = String(h.n || '').trim();
        const arFirst = ar.split(/\s+/)[0] || '';
        const enFirst = (en.split(/[\s-]+/)[0] || '').toLowerCase();
        return Boolean(
          (ar && text.includes(ar)) ||
          (arFirst.length >= 4 && text.includes(arFirst)) ||
          (en && text.toLowerCase().includes(en.toLowerCase())) ||
          (enFirst.length >= 4 && text.toLowerCase().includes(enFirst))
        );
      };
      const fullHit = findDawayaIndexItemSync(text);
      if (namedInQuestion(fullHit)) matchedDbItems.push(fullHit);
      for (const w of words) {
        const h = findDawayaIndexItemSync(w);
        if (h && namedInQuestion(h) && !matchedDbItems.some((x) => x.i === h.i)) {
          matchedDbItems.push(h);
          if (matchedDbItems.length >= 4) break;
        }
      }
      if (matchedDbItems.length > 0) {
        const linesDb = matchedDbItems.map((it) => {
          const alts = getDawayaClassifiedAlternatives(it, 3).exactEquivalents;
          const altStr = alts.length > 0 ? `| بدائل مطابقة أرخص: ${alts.map((a) => `${a.a || a.n} (${a.p || ''} ج.م)`).join('، ')}`: '';
          return `- الدواء المسجل بقاعدة دوايا: ${it.a || it.n} (${it.n}) | المادة الفعالة: ${it.g || 'راجع العبوة'} | التركيز: ${it.s || ''} | الشكل: ${it.f || ''} | السعر الاسترشادي المسجل: ${it.p ? it.p + 'ج.م': 'غير مسعر'} | الفئة: ${it.d || ''}${altStr}`;
        });
        dbDrugContext = `\n[بيانات الدواء الرسمية من قاعدة بيانات دوايا (26,572 دواء):\n${linesDb.join('\n')}]`;
      }

      const patientContext = isMedicalQuestion || matchedDbItems.length > 0
        ? buildPermittedPatientContextPrompt({
            profile,
            schedules,
            prescriptions,
            lang,
            localVerifiedReply: isDirectVerifiedMatch(localReply) ? localReply : null,
            topicMemory: contextualResult.topicMemory,
          })
        : '';
      const enrichedQuestion = [text, dbDrugContext, patientContext].filter(Boolean).join('\n\n');

      // True only when the patient block is the empty placeholder version, so the answer is the same
      // for every visitor asking this question and the server may keep it.
      const patientContextIsPlaceholder =
        !patientContext ||
        isPlaceholderOnlyPatientContext({ profile, schedules, prescriptions });

      // Answer from the site's own data when it can: an order status, a price the site
      // already shows, or how to do something in the app. Anything else goes to the AI
      // exactly as before. The local answer reuses the same reply pipeline.
      let localAnswerText = '';
      try {
        const commerce = getCommerceState();
        const local = answerFromSiteData(text, {
          orders: commerce.orders || [],
          pharmacies: commerce.pharmacies || [],
          cataloguePrice: (q) => {
            const hit = findDawayaIndexItemSync(q.replace(/سعر|بكام|كم|\?|؟/g, '').trim());
            if (!hit) return null;
            return { name: hit.a || hit.n || '', price: hit.p ? Number(hit.p) : null };
          },
        });
        if (local) localAnswerText = local.text;
      } catch {
        localAnswerText = '';
      }
      let rawAiResponse = localAnswerText;
      if (!rawAiResponse) {
        const cacheKey = cacheableQuestionKey(enrichedQuestion);
        const remembered = cacheKey ? sessionAnswerCache.get(cacheKey) : undefined;
        rawAiResponse = remembered || (await askGemini(enrichedQuestion, history, text, patientContextIsPlaceholder));
        if (cacheKey && !remembered && rawAiResponse) {
          sessionAnswerCache.set(cacheKey, rawAiResponse);
          if (sessionAnswerCache.size > 40) {
            const oldest = sessionAnswerCache.keys().next().value;
            if (oldest) sessionAnswerCache.delete(oldest);
          }
        }
      }
      const { cleanReplyText, detectedIntent } = extractAiToolCallFromResponse(rawAiResponse);

      if (
        detectedIntent &&
        detectedIntent.matched &&
        dispatchDetectedAction(detectedIntent, date, shouldSpeakReply, cleanReplyText)
      ) {
        return;
      }

      // Last check: a reply that still carries internal material (a prompt header, a field name,
      // a provider) becomes the same fixed line instead of reaching the bubble.
      const finalText = scrubInternalLeak(cleanReplyText || rawAiResponse);
      chatMemoryRef.current = recordSuggestedMedsInMemory(chatMemoryRef.current, finalText, localDbMeds);
      const botMsg: EnhancedChatUiMessage = {
        id: `msg-${Date.now()}-ai`,
        who: 'bot',
        text: finalText,
        date,
        isAi: true,
        ...(isClinicalAnswerText(finalText) ? { links: chipsForAnswer(matchedLinks || [], finalText) } : {}),
        ...(isClinicalAnswerText(finalText) && matchedFollowUpPrompts.length > 0 ? { followUpPrompts: matchedFollowUpPrompts } : {}),
      };
      setMsgs((m) => [...m, botMsg]);
      setLoading(false);
      if (shouldSpeakReply) speakText(finalText, lang);
      return;
    } catch (err) {
      console.warn('AI fallback to local reply:', err);
    }

    // 4) Offline Fallback (uses 26,572 database match or contextualResult if available)
    const directDbHit = findDawayaIndexItemSync(text) || text.split(/[\s،,.؟?+\-/]+/).filter((w) => w.length >= 4).map((w) => findDawayaIndexItemSync(w)).find(Boolean) || null;
    const dbFallbackText = directDbHit
      ? (isAr
          ? `بيانات الدواء من موسوعة دوايا الرسمية:\n• الاسم التجاري: ${directDbHit.a || directDbHit.n} (${directDbHit.n})\n• المادة الفعالة: ${directDbHit.g || 'راجع النشرة الداخلية'}\n• التركيز والشكل: ${directDbHit.s || ''} (${directDbHit.f || ''})\n• الاستخدام والفئة: ${directDbHit.d || 'مستحضر دوائي معتمد'}\n• السعر الاسترشادي المسجل في مصر: ${directDbHit.p ? directDbHit.p + 'ج.م': 'غير مسعّر'}`
          : `Official DAWAYA Drug Record:\n• Brand Name: ${directDbHit.n} (${directDbHit.a || ''})\n• Active Ingredient: ${directDbHit.g || 'See leaflet'}\n• Strength & Form: ${directDbHit.s || ''} (${directDbHit.f || ''})\n• Official Price: ${directDbHit.p ? directDbHit.p + 'EGP': 'N/A'}`)
      : '';
    const colloquialFallback = contextualResult.handledFast
      ? contextualResult.replyText
      : dbFallbackText || buildOpenEgyptianOfflineFallback(text, lang);
    chatMemoryRef.current = recordSuggestedMedsInMemory(chatMemoryRef.current, colloquialFallback, localDbMeds);
    const botMsg: EnhancedChatUiMessage = {
      id: `msg-${Date.now()}-fallback`,
      who: 'bot',
      text: colloquialFallback,
      date,
      isAi: true,
      ...(isClinicalAnswerText(colloquialFallback) ? { links: chipsForAnswer(matchedLinks || [], colloquialFallback) } : {}),
        ...(isClinicalAnswerText(colloquialFallback) && matchedFollowUpPrompts.length > 0 ? { followUpPrompts: matchedFollowUpPrompts } : {}),
    };
    setMsgs((m) => [...m, botMsg]);
    setLoading(false);
    if (shouldSpeakReply) speakText(colloquialFallback, lang);
  }

  async function handleFileAttachment(e: ChangeEvent<HTMLInputElement>) {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    const forcedCat = forcedUploadCategoryRef.current;
    forcedUploadCategoryRef.current = undefined;
    e.target.value = '';
    if (fileList.length === 0 || loading) return;

    const file = fileList[0];
    const date = new Date().toLocaleDateString(isAr ? 'ar-EG': 'en-GB');
    const validation = validateMedicalUploadFile(file);
    if (!validation.valid) {
      setMsgs((m) => [
        ...m,
        {
          id: `msg-${Date.now()}-file-err`,
          who: 'bot',
          text: isAr ? validation.errorAr : validation.errorEn,
          date,
          isAi: true,
        },
      ]);
      return;
    }

    setLoading(true);
    setUploadProgress(20);

    try {
      const multiCompressed = await compressMultipleMedicalFiles(fileList);
      setUploadProgress(55);

      setMsgs((m) => [
        ...m,
        {
          id: `msg-${Date.now()}-file-user`,
          who: 'me',
          text: isAr
            ? `رفعت مستند (${multiCompressed.pageCount} صفحة): ${multiCompressed.combinedFileName}`
            : `Attached medical document (${multiCompressed.pageCount} page(s)): ${multiCompressed.combinedFileName}`,
          attachmentPreviewUrl: multiCompressed.previewDataUrl,
          attachmentFileName: multiCompressed.combinedFileName,
          date,
        },
      ]);

      const analysis = await analyzeUploadedMedicalDocument({
        base64Data: multiCompressed.primaryBase64,
        previewDataUrl: multiCompressed.previewDataUrl,
        fileName: validation.sanitizedFileName,
        mimeType: multiCompressed.mimeType,
        fileSize: multiCompressed.totalSize,
        lang,
        forcedCategory: forcedCat,
        pdfPageCount: multiCompressed.pageCount,
        pdfExtractedText: multiCompressed.combinedPdfText,
        additionalPageImagesBase64: multiCompressed.allPageImagesBase64,
      });
      setUploadProgress(90);

      const proposal = createPendingActionProposal({
        actionType: 'save_medical_document',
        args: {
          title: analysis.title,
          category: analysis.category,
          fileName: analysis.fileName,
          mimeType: analysis.mimeType,
          fileSize: analysis.fileSize,
          previewDataUrl: analysis.previewDataUrl,
          extractedSummary: isAr ? analysis.extractedSummaryAr : analysis.extractedSummaryEn,
          extractedFields: analysis.extractedFields,
          unreadableFields: analysis.unreadableFields,
          extractedPrescriptions: analysis.extractedPrescriptions,
          saveExtractedPrescriptions: true,
        },
        profile,
        schedules,
        prescriptions,
        previewImageUrl: multiCompressed.previewDataUrl,
        rawFileForUpload: file,
        base64DataForUpload: multiCompressed.primaryBase64,
      });

      setMsgs((m) => [
        ...m,
        {
          id: `msg-${Date.now()}-doc-proposal`,
          who: 'bot',
          text: isAr
            ? `قرأتلك الصورة اللي رفعتها! ${analysis.extractedSummaryAr}`
            : analysis.extractedSummaryEn,
          date,
          isAi: true,
          actionProposal: proposal,
        },
      ]);
    } catch (err) {
      console.error('Document analysis error:', err);
      setMsgs((m) => [
        ...m,
        {
          id: `msg-${Date.now()}-doc-fail`,
          who: 'bot',
          text: isAr
            ? 'تعذّر قراءة الصورة بوضوح. يُرجى إعادة تصويرها في إضاءة أفضل.'
            : 'Could not analyze the attached image. Please try again with a clearer image.',
          date,
          isAi: true,
        },
      ]);
    } finally {
      setUploadProgress(null);
      setLoading(false);
    }
  }

  async function handleConfirmProposal(
    proposalId: string,
    editedFields?: Record<string, string>
  ) {
    const targetMsg = msgs.find((m) => m.actionProposal?.id === proposalId);
    if (!targetMsg || !targetMsg.actionProposal) return;

    const effectiveProposal = editedFields
      ? applyEditedFieldsToProposal(
          targetMsg.actionProposal,
          editedFields,
          profile,
          schedules,
          prescriptions
        )
      : targetMsg.actionProposal;

    const execResult = await executeConfirmedAiAction({
      proposal: effectiveProposal,
      authenticatedUid: user?.uid,
      confirmedByPatient: true,
      currentProfile: profile,
      currentSchedules: schedules,
      currentPrescriptions: prescriptions,
      onProfileUpdated: (nextP) => setProfile(nextP),
      onSchedulesUpdated: (nextS) => setSchedules(nextS),
      onPrescriptionsUpdated: (nextRx) => setPrescriptions(nextRx),
    });

    setMsgs((prev) =>
      prev.map((m) => {
        if (m.actionProposal?.id !== proposalId) return m;
        return {
          ...m,
          actionProposal: {
            ...effectiveProposal,
            status: execResult.success ? 'confirmed_saved': 'failed',
            resultMessageAr: execResult.messageAr,
            resultMessageEn: execResult.messageEn,
          },
        };
      })
    );
  }

  function handleCancelProposal(proposalId: string) {
    setMsgs((prev) =>
      prev.map((m) => {
        if (m.actionProposal?.id !== proposalId || !m.actionProposal) return m;
        return {
          ...m,
          actionProposal: {
            ...m.actionProposal,
            status: 'cancelled',
            resultMessageAr: 'تم إلغاء العملية، ولم يُحفظ أي تغيير.',
            resultMessageEn: 'Action cancelled. No changes were saved to your account.',
          },
        };
      })
    );
  }

  async function handleDirectAudioMessage(audioBase64: string, audioMimeType: string) {
    setLoading(true);
    const date = new Date().toLocaleDateString(isAr ? 'ar-EG': 'en-GB');
    setVoiceNote(isAr ? 'الذكاء الاصطناعي بيسمع الريكورد ويترجمه ويرد عليك...': 'Processing your voice message...');
    setMsgs((prev) => [
      ...prev,
      { id: `${Date.now()}-u`, who: 'me', text: isAr ? 'رسالة صوتية مسجلة...': 'Voice message...'},
    ]);
    try {
      const history: ChatMessage[] = msgs.slice(-6).map((m) => ({ who: m.who, text: m.text || '' }));
      const { transcript, reply } = await askGeminiWithAudio(audioBase64, audioMimeType, history, '', lang);
      const cleanedReply = cleanAssistantMarkdown(reply);
      setMsgs((prev) => {
        const updated = [...prev];
        for (let i = updated.length - 1; i >= 0; i--) {
          if (updated[i].who === 'me' && ((updated[i].text || '').startsWith('رسالة صوتية') || (updated[i].text || '').startsWith('Voice message'))) {
            if (transcript) updated[i] = { ...updated[i], text: `${transcript}`};
            break;
          }
        }
        return [...updated, { id: `${Date.now()}-b`, who: 'bot', text: cleanedReply, date, isAi: true }];
      });
      setVoiceNote('');
      if (autoSpeak) {
        speakText(cleanedReply, lang, 1.0);
      }
    } catch {
      setVoiceNote('');
      setMsgs((prev) => [
        ...prev,
        {
          id: `${Date.now()}-b`,
          who: 'bot',
          text: isAr
            ? 'تعذّر تحويل التسجيل الصوتي، أو أن الاتصال بالإنترنت ضعيف. يمكنك إعادة التسجيل أو كتابة سؤالك.'
            : 'Could not process the voice recording clearly. Please try again or type your question.',
          date,
          isAi: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  async function toggleVoiceMic() {
    if (listening) {
      if (directRecRef.current) {
        const rec = directRecRef.current;
        directRecRef.current = null;
        setListening(false);
        setVoiceNote('');
        rec.stopAndSend();
        return;
      }
      stopListenRef.current?.stop();
      stopListenRef.current = null;
      setListening(false);
      setVoiceNote('');
      return;
    }

    if (!isDirectAudioRecordingSupported()) {
      setVoiceNote(
        isAr
          ? 'متصفحك الحالي مش بيدعم تسجيل المايك المباشر. جرب تفتح من Chrome أو التطبيق.'
          : 'Your browser does not support direct microphone recording.'
      );
      return;
    }

    directRecRef.current?.cancel();
    setVoiceNote(
      isAr
        ? 'جاري تسجيل الريكورد مباشرة... اتكلم براحتك ولما تخلص اضغط على زر المايك تاني للإرسال'
        : 'Recording directly... Speak naturally and tap the mic button again to send'
    );
    setListening(true);

    directRecRef.current = await startDirectAudioRecording({
      autoStopOnSilence: false,
      maxDurationMs: 60000,
      onAudioReady: (audioBase64, audioMimeType) => {
        directRecRef.current = null;
        setListening(false);
        setVoiceNote('');
        handleDirectAudioMessage(audioBase64, audioMimeType);
      },
      onError: (errMsg) => {
        directRecRef.current = null;
        setListening(false);
        setVoiceNote(
          errMsg === 'no-speech'
            ? (isAr ? 'التسجيل قصير جداً أو مفيش صوت واضح، جرب تسجل تاني.': 'Recording too short.')
            : (isAr ? 'يرجى السماح بصلاحية المايكروفون لتسجيل الريكورد.': errMsg)
        );
      },
    });
    if (!directRecRef.current) {
      setListening(false);
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    ask(q);
  };

  return (
    <main className="wrap narrow stack">
      <section className="card ds-screen">
        <div>
          <h1 className="ds-h1">
            {isAr ? 'المساعد الدوائي الذكي وقارئ الروشتات': t('asstTitle')}
          </h1>
          <p className="ds-sub"style={{ marginTop: 4 }}>
            {isAr
              ? 'ارفع صورة روشتتك أو نشرة الدواء، أو اسألني عن أي دواء وجرعته وبدائله في مصر.'
              : 'Upload a prescription or medication leaflet, or ask about any medication and schedule.'}
          </p>
        </div>

        <div className="ds-toolbar">
          <button
            type="button"
            className="btn"
            onClick={() => {
              forcedUploadCategoryRef.current = 'prescription';
              fileInputRef.current?.click();
            }}
            disabled={loading}
          >
            <Icon name="paperclip"size={17} />
            {isAr ? 'ارفع روشتة': 'Upload Rx'}
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              forcedUploadCategoryRef.current = 'leaflet';
              fileInputRef.current?.click();
            }}
            disabled={loading}
          >
            <Icon name="bookOpen"size={17} />
            {isAr ? 'نشرة دواء': 'Leaflet'}
          </button>
          <span className="spacer"/>
          <button
            type="button"
            className="iconbtn bordered"
            onClick={() => setVoiceCallOpen(true)}
            aria-label={isAr ? 'مكالمة الطبيب': 'Voice Call'}
            title={isAr ? 'مكالمة الطبيب': 'Voice Call'}
          >
            <Icon name="phoneCall"size={18} />
          </button>
          <details className="ds-menu">
            <summary aria-label={isAr ? 'المزيد': 'More'}>
              <Icon name="ellipsisVertical"size={18} />
            </summary>
            <div className="ds-menu-pop">
              <button
                type="button"
                onClick={() => {
                  if (autoSpeak) stopSpeech();
                  setAutoSpeak((v) => !v);
                }}
              >
                <Icon name="volume2"size={16} />
                {isAr ? (autoSpeak ? 'نطق الرد: شغال': 'نطق الرد') : autoSpeak ? 'Voice: on': 'Voice'}
                {autoSpeak && <Icon name="check"size={15} style={{ marginInlineStart: 'auto'}} />}
              </button>
              {msgs.length > 0 && (
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    stopSpeech();
                    setMsgs([]);
                  }}
                >
                  <Icon name="trash2"size={16} />
                  {isAr ? 'مسح المحادثة': 'Clear Chat'}
                </button>
              )}
            </div>
          </details>
        </div>
      </section>

      {voiceNote && <div className="notice tip">{voiceNote}</div>}

      <section className="card ds-screen"aria-label={t('asstTitle')}>
        <div className="chat"aria-live="polite">
          {msgs.length === 0 && (
            <div className="ds-empty">
              <span className="ds-empty-icon">
                <Icon name="messageCircle"size={22} />
              </span>
              <p className="ds-empty-body">
                {isAr
                  ? 'مرحبًا بك. أنا المساعد الصيدلاني في دوايا. يمكنك سؤالي عن ملفك الصحي أو عن أي استفسار دوائي، أو إرفاق صورة روشتة أو تحليل لقراءتها.'
                  : 'Welcome to your AI Personal Health Assistant! Choose a quick action below, type a command, or attach a prescription or lab image.'}
              </p>
            </div>
          )}

          {msgs.map((m, i) => {
            if (m.who === 'me') {
              return (
                <div key={m.id || i} className="msg me">
                  {m.attachmentPreviewUrl && (
                    <div style={{ marginBottom: 6 }}>
                      <img
                        src={m.attachmentPreviewUrl}
                        alt={m.attachmentFileName || 'Attachment'}
                        style={{
                          maxWidth: 220,
                          maxHeight: 160,
                          borderRadius: 8,
                          border: '1px solid rgba(255,255,255,0.4)',
                          display: 'block',
                        }}
                      />
                    </div>
                  )}
                  <div>{m.text}</div>
                </div>
              );
            }

            const plainForSpeech = extractAnswerPlainText(m, lang);

            if (m.isAi && (m.text || m.actionProposal)) {
              return (
                <article key={m.id || i} className="ds-answer">
                  <header className="ds-answer-head">
                    <span className="ds-avatar">
                      <Icon name="sparkles"size={15} />
                    </span>
                    <div className="ds-who">
                      <span className="ds-who-name">
                        {m.actionProposal
                          ? isAr
                            ? 'إجراء جاهز للتأكيد في حسابك'
                            : 'Proposed Health Action'
                          : m.isSystemActionResult
                            ? isAr
                              ? 'بيانات متسجلة في ملفك الصحي'
                              : 'Saved Patient Health Record'
                            : isAr
                              ? 'مساعدك الصيدلاني الذكي'
                              : 'Structured Medical Answer'}
                      </span>
                      <span className="ds-meta">
                        {t('asstChecked')} {m.date}
                      </span>
                    </div>
                    {plainForSpeech && (
                      <button
                        type="button"
                        className="ds-linkbtn"
                        onClick={() => speakText(plainForSpeech, lang)}
                        title={isAr ? 'اسمع الإجابة بالصوت': 'Listen to answer'}
                      >
                        <Icon name="volume2"size={14} />
                        {isAr ? 'اسمع الإجابة': 'Listen'}
                      </button>
                    )}
                  </header>

                  {m.text && (
                    <FormattedClinicalText
                      text={m.text}
                      linking={{ index: medicineNameIndex, priority: medicineCandidatesFromLinks(m.links) }}
                    />
                  )}

                  {m.actionProposal && (
                    <AiActionConfirmationCard
                      proposal={m.actionProposal}
                      lang={lang}
                      onConfirm={handleConfirmProposal}
                      onCancel={handleCancelProposal}
                    />
                  )}

                  {m.followUpPrompts && m.followUpPrompts.length > 0 && (
                    <div className="ds-triage">
                      <span className="ds-triage-title">
                        {isAr
                          ? 'أسئلة الطبيب الذكي التفاعلية لتحديد السبب بدقة (اضغط على حالتك)'
                          : 'Interactive AI Doctor Triage Questions (Tap your case)'}
                      </span>
                      <div className="chips">
                        {m.followUpPrompts.map((fp, idx) => (
                          <button
                            key={idx}
                            type="button"
                            className="chip"
                            disabled={loading}
                            onClick={() => ask(isAr ? fp.queryAr : fp.queryEn)}
                          >
                            {isAr ? fp.labelAr : fp.labelEn}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {m.links && m.links.length > 0 && (
                    <div className="chips">
                      {m.links.map((l, k) => (
                        <Link key={l.to + k} to={l.to} className="chip">
                          <Icon name="chevronLeft"size={14} />
                          {pick(l.label, lang)}
                        </Link>
                      ))}
                    </div>
                  )}
                </article>
              );
            }

            const r = m.reply;
            if (!r) return null;
            return (
              <article
                key={m.id || i}
                className={`ds-answer${r.kind === 'text'&& (r.tone === 'warn'|| r.tone === 'alert') ? 'ds-answer--warn': ''}`}
                role={r.kind === 'text'&& r.tone === 'alert'? 'alert': undefined}
              >
                <header className="ds-answer-head">
                  <span className="ds-avatar">
                    <Icon name="shieldCheck"size={15} />
                  </span>
                  <div className="ds-who">
                    <span className="ds-who-name">
                      {isAr ? 'إرشادات الطوارئ والسلامة': 'Verified Safety Protocol'}
                    </span>
                    <span className="ds-meta">
                      {t('asstChecked')} {m.date}
                    </span>
                  </div>
                  <button type="button"className="ds-linkbtn"onClick={() => speakText(plainForSpeech, lang)}>
                    <Icon name="volume2"size={14} />
                    {isAr ? 'اسمع الإجابة': 'Listen'}
                  </button>
                </header>
                <FormattedClinicalText
                  text={plainForSpeech}
                  linking={{
                    index: medicineNameIndex,
                    priority: medicineCandidatesFromLinks(r.kind === 'text' ? r.links : undefined),
                  }}
                />
              </article>
            );
          })}

          {uploadProgress !== null && (
            <div className="ds-loading">
              <span className="ds-spinner"/>
              <span>
                {isAr
                  ? `بقرألك الصورة وبجهز البيانات (${uploadProgress}%)...`
                  : `Analyzing medical document (${uploadProgress}%)...`}
              </span>
            </div>
          )}

          {loading && uploadProgress === null && (
            <div className="ds-loading">
              <span className="ds-spinner"/>
              <span>{isAr ? 'ثانية واحدة بجهزلك الرد...': 'Preparing response...'}</span>
            </div>
          )}
          <div ref={end} />
        </div>

        <div className="chips">
          {smartActionChips.slice(0, 2).map((sc) => (
            <button
              key={sc.label}
              type="button"
              className="chip"
              onClick={() => {
                if (sc.isUploadTrigger) {
                  fileInputRef.current?.click();
                } else {
                  ask(sc.prompt);
                }
              }}
              disabled={loading}
            >
              <Icon name={sc.isUploadTrigger ? 'camera': 'clipboardList'} size={15} />
              {stripEmoji(sc.label)}
            </button>
          ))}
        </div>

        <details>
          <summary className="ds-disclosure">
            <Icon name="lightbulb"size={15} />
            {isAr ? 'اقتراحات وأسئلة سريعة (اضغط للفتح)': 'Quick Suggestions & FAQs'}
            <Icon name="chevronDown"size={15} className="chev"/>
          </summary>
          <div className="chips"style={{ marginTop: 8 }}>
            {smartActionChips.slice(2).map((sc) => (
              <button key={sc.label} type="button"className="chip"onClick={() => ask(sc.prompt)} disabled={loading}>
                {stripEmoji(sc.label)}
              </button>
            ))}
            {(CHIPS[lang] || CHIPS.en).slice(0, 4).map((c) => (
              <button key={c} type="button"className="chip"onClick={() => ask(c)} disabled={loading}>
                {c}
              </button>
            ))}
          </div>
        </details>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,application/pdf"
          style={{ display: 'none'}}
          onChange={handleFileAttachment}
        />

        <form className="chatform"onSubmit={submit}>
          <button
            type="button"
            className="iconbtn bordered"
            onClick={() => fileInputRef.current?.click()}
            title={
              isAr
                ? 'ارفع صورة روشتة أو تحليل أو تقرير طبي'
                : 'Attach prescription, lab result, or medical report'
            }
            aria-label={isAr ? 'أرفق صورة': 'Attach'}
            disabled={loading}
          >
            <Icon name="paperclip"size={18} />
          </button>
          <div className="ds-field">
            <input
              value={q}
              maxLength={2000}
              onChange={(e) => setQ(e.target.value)}
              placeholder={
                isAr
                  ? 'اسألني أي سؤال أو اطلب أمر...'
                  : 'Ask a question or give a command...'
              }
              aria-label={t('asstPlaceholder')}
              disabled={loading}
            />
            <button
              type="button"
              className="iconbtn"
              onClick={toggleVoiceMic}
              title={isAr ? 'اتكلم بالمايك': 'Speak with microphone'}
              aria-label={isAr ? 'اتكلم بالمايك': 'Speak'}
              style={listening ? { color: 'var(--ds-danger)'} : undefined}
            >
              <Icon name={listening ? 'square': 'mic'} size={18} />
            </button>
          </div>
          <button className="btn"disabled={loading || !q.trim()}>
            {loading ? '...': isAr ? 'ابعت': t('asstSend')}
          </button>
        </form>
      </section>
      <p className="alert">{t('asstScope')}</p>
      <VoiceDoctorCallModal isOpen={voiceCallOpen} onClose={() => setVoiceCallOpen(false)} />
    </main>
  );
}
