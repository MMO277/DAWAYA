import { loadSharedCloudAiKey, hasApiKey } from './geminiApi';
import { ensureDawayaDatabaseLoaded, findDawayaIndexItemSync, getDawayaClassifiedAlternatives } from './dawayaDrugDatabaseService';
import VoiceDoctorCallModal from './VoiceDoctorCallModal';
import { pick } from './types';
import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { useLang } from './i18n';
import { useTheme } from './theme';
import { tryExecuteAssistantCommand } from './assistantCommandRouter';
import { createEmptyChatMemory, tryAnswerLocallyWithMemory } from './localClinicalChatEngine';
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
  generateContextualSiteReply,
  matchSpecialtyClinicLinks,
  matchInteractiveTriagePrompts,
  getSmartAssistantActionChips,
  useSyncedAiConversation,
} from './aiConversationContext';
import AiActionConfirmationCard from './AiActionConfirmationCard';

const CHIPS: Record<string, string[]> = {
  ar: [
    'هو المضاد الحيوي بيعالج البرد والأنفلونزا؟',
    'إيه خطورة حقنة البرد (مجموعة البرد)؟',
    'ينفع أوقف المضاد أول ما أحس إني خفيت؟',
    'أعمل إيه لو نسيت جرعة المضاد الحيوي؟',
    'شرب اللبن بيبطل مفعول المضاد الحيوي؟',
    'إزاي أحفظ المضاد الحيوي الشراب بتاع الأطفال؟',
    'المضاد الحيوي بيعمل إسهال؟ وإيه فايدة الزبادي؟',
    'هل المضاد الحيوي بيأثر على حبوب منع الحمل؟',
    'إيه أحسن مضاد حيوي لوجع الضرس والأسنان؟',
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

function FormattedClinicalText({ text }: { text: string }) {
  const cleaned = cleanAssistantMarkdown(text);
  const blocks = cleaned.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);

  return (
    <div style={{ display: 'grid', gap: '8px', lineHeight: 1.75, fontSize: '0.95rem', marginTop: '4px' }}>
      {blocks.map((block, bIdx) => {
        const isWarnBlock = block.startsWith('⚠️') || block.startsWith('🚨') || block.startsWith('⛔');
        const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);

        if (isWarnBlock) {
          return (
            <div
              key={bIdx}
              style={{
                background: '#fffbeb',
                border: '1px solid #fde68a',
                borderInlineStart: '4px solid #f59e0b',
                borderRadius: '10px',
                padding: '10px 12px',
                color: '#78350f',
              }}
            >
              {lines.map((line, lIdx) => (
                <div
                  key={lIdx}
                  style={{
                    fontWeight: lIdx === 0 ? 700 : 400,
                    marginBottom: lIdx < lines.length - 1 ? '4px' : 0,
                  }}
                >
                  {line}
                </div>
              ))}
            </div>
          );
        }

        return (
          <div key={bIdx} style={{ display: 'grid', gap: '4px' }}>
            {lines.map((line, lIdx) => {
              const isNumbered = /^\d+\.\s/.test(line);
              const isBullet = line.startsWith('•') || line.startsWith('-');
              const colonIdx = line.indexOf(':');

              if (isNumbered) {
                return (
                  <div
                    key={lIdx}
                    style={{
                      background: 'var(--ai-card-bg)',
                      border: '1px solid var(--ai-card-line)',
                      borderRadius: '8px',
                      padding: '8px 12px',
                      color: 'var(--ai-text)',
                    }}
                  >
                    {colonIdx > 0 && colonIdx < 65 ? (
                      <>
                        <strong style={{ color: 'var(--ai-text-strong)' }}>{line.slice(0, colonIdx + 1)}</strong>
                        <span>{line.slice(colonIdx + 1)}</span>
                      </>
                    ) : (
                      <strong style={{ color: 'var(--ai-text-strong)' }}>{line}</strong>
                    )}
                  </div>
                );
              }

              if (isBullet) {
                return (
                  <div key={lIdx} style={{ paddingInlineStart: '8px', color: 'var(--ai-text)' }}>
                    {colonIdx > 0 && colonIdx < 50 ? (
                      <>
                        <strong style={{ color: 'var(--ai-text-strong)' }}>{line.slice(0, colonIdx + 1)}</strong>
                        <span>{line.slice(colonIdx + 1)}</span>
                      </>
                    ) : (
                      line
                    )}
                  </div>
                );
              }

              return (
                <p
                  key={lIdx}
                  style={{
                    margin: 0,
                    fontWeight: lIdx === 0 && lines.length > 1 && line.endsWith(':') ? 700 : 400,
                    color: lIdx === 0 && line.endsWith(':') ? 'var(--ai-text-strong)' : 'var(--ai-text)',
                  }}
                >
                  {line}
                </p>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

export default function Assistant() {
  const { t, lang, setLang } = useLang();
  const { dark, toggle: toggleTheme } = useTheme();
  const navigate = useNavigate();
  const { indexItems: localDbMeds } = useDawayaDrugDatabase();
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
    end.current?.scrollIntoView({ block: 'nearest' });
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
            'من عنيا ليك! جهزتلك الطلب ده عشان تراجعه، بص عليه ودوس «أيوه، أكد واحفظ» عشان يتسجل في ملفك:'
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

    const date = new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-GB');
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
    const inChatLocalReply = tryAnswerLocallyWithMemory(text, localDbMeds, chatMemoryRef.current);
    if (inChatLocalReply.handled) {
      chatMemoryRef.current = inChatLocalReply.updatedMemory;
      setMsgs((m) => [...m, { id: `msg-${Date.now()}-local`, who: 'bot', text: inChatLocalReply.replyText, date, isAi: true }]);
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
      const fullHit = findDawayaIndexItemSync(text);
      if (fullHit) matchedDbItems.push(fullHit);
      for (const w of words) {
        const h = findDawayaIndexItemSync(w);
        if (h && !matchedDbItems.some((x) => x.i === h.i)) {
          matchedDbItems.push(h);
          if (matchedDbItems.length >= 4) break;
        }
      }
      if (matchedDbItems.length > 0) {
        const linesDb = matchedDbItems.map((it) => {
          const alts = getDawayaClassifiedAlternatives(it, 3).exactEquivalents;
          const altStr = alts.length > 0 ? ` | بدائل مطابقة أرخص: ${alts.map((a) => `${a.a || a.n} (${a.p || ''} ج.م)`).join('، ')}` : '';
          return `- الدواء المسجل بقاعدة دوايا: ${it.a || it.n} (${it.n}) | المادة الفعالة: ${it.g || 'راجع العبوة'} | التركيز: ${it.s || ''} | الشكل: ${it.f || ''} | السعر الرسمي: ${it.p ? it.p + ' ج.م' : 'غير مسعر'} | الفئة: ${it.d || ''}${altStr}`;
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
      const rawAiResponse = localAnswerText || (await askGemini(enrichedQuestion, history, text));
      const { cleanReplyText, detectedIntent } = extractAiToolCallFromResponse(rawAiResponse);

      if (
        detectedIntent &&
        detectedIntent.matched &&
        dispatchDetectedAction(detectedIntent, date, shouldSpeakReply, cleanReplyText)
      ) {
        return;
      }

      const finalText = cleanReplyText || rawAiResponse;
      const botMsg: EnhancedChatUiMessage = {
        id: `msg-${Date.now()}-ai`,
        who: 'bot',
        text: finalText,
        date,
        isAi: true,
        ...(matchedLinks && matchedLinks.length > 0 ? { links: matchedLinks } : {}),
        ...(matchedFollowUpPrompts.length > 0 ? { followUpPrompts: matchedFollowUpPrompts } : {}),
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
          ? `💊 بيانات الدواء من موسوعة دوايا الرسمية:\n• الاسم التجاري: ${directDbHit.a || directDbHit.n} (${directDbHit.n})\n• المادة الفعالة: ${directDbHit.g || 'راجع النشرة الداخلية'}\n• التركيز والشكل: ${directDbHit.s || ''} (${directDbHit.f || ''})\n• الاستخدام والفئة: ${directDbHit.d || 'مستحضر دوائي معتمد'}\n• السعر الرسمي في مصر: ${directDbHit.p ? directDbHit.p + ' ج.م' : 'غير مسعّر'}`
          : `💊 Official DAWAYA Drug Record:\n• Brand Name: ${directDbHit.n} (${directDbHit.a || ''})\n• Active Ingredient: ${directDbHit.g || 'See leaflet'}\n• Strength & Form: ${directDbHit.s || ''} (${directDbHit.f || ''})\n• Official Price: ${directDbHit.p ? directDbHit.p + ' EGP' : 'N/A'}`)
      : '';
    const colloquialFallback = contextualResult.handledFast
      ? contextualResult.replyText
      : dbFallbackText || buildOpenEgyptianOfflineFallback(text, lang);
    const botMsg: EnhancedChatUiMessage = {
      id: `msg-${Date.now()}-fallback`,
      who: 'bot',
      text: colloquialFallback,
      date,
      isAi: true,
      ...(matchedLinks && matchedLinks.length > 0 ? { links: matchedLinks } : {}),
        ...(matchedFollowUpPrompts.length > 0 ? { followUpPrompts: matchedFollowUpPrompts } : {}),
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
    const date = new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-GB');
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
            ? `📎 رفعت مستند (${multiCompressed.pageCount} صفحة): ${multiCompressed.combinedFileName}`
            : `📎 Attached medical document (${multiCompressed.pageCount} page(s)): ${multiCompressed.combinedFileName}`,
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
            ? '⚠️ معلش، معرفتش أقرأ الصورة دي كويس. جرب تصورها تاني في إضاءة أوضح.'
            : '⚠️ Could not analyze the attached image. Please try again with a clearer image.',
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
            status: execResult.success ? 'confirmed_saved' : 'failed',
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
            resultMessageAr: 'خلاص تمام، لغيت العملية ومتحفظش أي تغيير.',
            resultMessageEn: 'Action cancelled. No changes were saved to your account.',
          },
        };
      })
    );
  }

  async function handleDirectAudioMessage(audioBase64: string, audioMimeType: string) {
    setLoading(true);
    const date = new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-GB');
    setVoiceNote(isAr ? '⏳ الذكاء الاصطناعي بيسمع الريكورد ويترجمه ويرد عليك...' : '⏳ Processing your voice message...');
    setMsgs((prev) => [
      ...prev,
      { id: `${Date.now()}-u`, who: 'me', text: isAr ? '🎙️ رسالة صوتية مسجلة...' : '🎙️ Voice message...' },
    ]);
    try {
      const history: ChatMessage[] = msgs.slice(-6).map((m) => ({ who: m.who, text: m.text }));
      const { transcript, reply } = await askGeminiWithAudio(audioBase64, audioMimeType, history, '', lang);
      const cleanedReply = cleanAssistantMarkdown(reply);
      setMsgs((prev) => {
        const updated = [...prev];
        for (let i = updated.length - 1; i >= 0; i--) {
          if (updated[i].who === 'me' && updated[i].text.startsWith('🎙️')) {
            if (transcript) updated[i] = { ...updated[i], text: `🎙️ ${transcript}` };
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
            ? 'معلش معرفتش أسمع الريكورد بوضوح أو الاتصال بالإنترنت ضعيف. ممكن تسجل تاني أو تكتب سؤالك؟'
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
        ? '🎙️ جاري تسجيل الريكورد مباشرة... اتكلم براحتك ولما تخلص اضغط على زر المايك تاني للإرسال'
        : '🎙️ Recording directly... Speak naturally and tap the mic button again to send'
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
            ? (isAr ? 'التسجيل قصير جداً أو مفيش صوت واضح، جرب تسجل تاني.' : 'Recording too short.')
            : (isAr ? 'يرجى السماح بصلاحية المايكروفون لتسجيل الريكورد.' : errMsg)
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
      <div
        className="card"
        style={{
          padding: '14px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
          border: '1px solid #cbd5e1',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '1.2rem' }}>
            🤖 {isAr ? 'المساعد الدوائي الذكي وقارئ الروشتات' : t('asstTitle')}
          </h1>
          <p className="small muted" style={{ margin: '2px 0 0' }}>
            {isAr
              ? 'ارفع صورة روشتتك أو نشرة الدواء، أو اسألني عن أي دواء وجرعته وبدائله في مصر.'
              : 'Upload a prescription or medication leaflet, or ask about any medication and schedule.'}
          </p>
        </div>
        <div className="row" style={{ gap: '6px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn small"
            onClick={() => {
              forcedUploadCategoryRef.current = 'prescription';
              fileInputRef.current?.click();
            }}
            disabled={loading}
          >
            📎 {isAr ? 'ارفع روشتة' : 'Upload Rx'}
          </button>
          <button
            type="button"
            className="btn small ghost"
            onClick={() => {
              forcedUploadCategoryRef.current = 'leaflet';
              fileInputRef.current?.click();
            }}
            disabled={loading}
          >
            📖 {isAr ? 'نشرة دواء' : 'Leaflet'}
          </button>
          <button
            type="button"
            className="btn small"
            onClick={() => setVoiceCallOpen(true)}
            style={{ background: '#10b981', color: '#ffffff', fontWeight: 800, borderColor: '#059669' }}
          >
            📞 {isAr ? 'مكالمة الطبيب' : 'Voice Call'}
          </button>
          <button
            type="button"
            className={`btn small ${autoSpeak ? '' : 'ghost'}`}
            onClick={() => {
              if (autoSpeak) stopSpeech();
              setAutoSpeak((v) => !v);
            }}
          >
            🔊 {isAr ? (autoSpeak ? 'الصوت: شغال' : 'نطق الرد') : 'Voice'}
          </button>
          {msgs.length > 0 && (
            <button
              type="button"
              className="btn small ghost"
              onClick={() => {
                stopSpeech();
                setMsgs([]);
              }}
              style={{ color: '#dc2626', borderColor: '#fca5a5' }}
            >
              🗑️ {isAr ? 'مسح المحادثة' : 'Clear Chat'}
            </button>
          )}
        </div>
      </div>

      {voiceNote && (
        <div className="notice tip" style={{ padding: '10px 14px', borderRadius: '10px' }}>
          {voiceNote}
        </div>
      )}

      <section className="card stack" aria-label={t('asstTitle')}>
        <div className="chat" aria-live="polite">
          {msgs.length === 0 && (
            <div className="msg bot">
              {isAr
                ? 'منورني يا فندم! أنا مساعدك الصحي الشخصي. قولي عايز تعمل إيه في ملفك الصحي أو اسألني أي سؤال يخطر في بالك بالمصري، أو دوس على زرار 📎 لو معاك صورة روشتة أو تحليل عايزني أقرأهولك.'
                : 'Welcome to your AI Personal Health Assistant! Choose a quick action below, type a command, or attach a prescription/lab image using 📎.'}
            </div>
          )}

          {msgs.map((m, i) => {
            if (m.who === 'me') {
              return (
                <div key={m.id || i} className="msg me">
                  {m.attachmentPreviewUrl && (
                    <div style={{ marginBottom: '6px' }}>
                      <img
                        src={m.attachmentPreviewUrl}
                        alt={m.attachmentFileName || 'Attachment'}
                        style={{
                          maxWidth: '220px',
                          maxHeight: '160px',
                          borderRadius: '8px',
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
                <div key={m.id || i} className="msg bot ai-reply">
                  <div
                    className="row"
                    style={{
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '6px',
                    }}
                  >
                    <span
                      className="badge"
                      style={{
                        background: m.actionProposal
                          ? '#fef3c7'
                          : m.isSystemActionResult
                            ? '#dcfce7'
                            : '#e0f2fe',
                        color: m.actionProposal
                          ? '#92400e'
                          : m.isSystemActionResult
                            ? '#166534'
                            : '#0369a1',
                        fontWeight: 700,
                        fontSize: '0.82rem',
                      }}
                    >
                      {m.actionProposal
                        ? isAr
                          ? 'إجراء جاهز للتأكيد في حسابك'
                          : 'Proposed Health Action — Confirmation Required'
                        : m.isSystemActionResult
                          ? isAr
                            ? '📋 بيانات متسجلة في ملفك الصحي'
                            : '📋 Saved Patient Health Record'
                          : isAr
                            ? 'مساعدك الصيدلاني الذكي'
                            : 'Structured Medical Answer'}
                    </span>
                    {plainForSpeech && (
                      <button
                        type="button"
                        className="chip"
                        onClick={() => speakText(plainForSpeech, lang)}
                        title={isAr ? 'اسمع الإجابة بالصوت' : 'Listen to answer'}
                      >
                        🔊 {isAr ? 'اسمع الإجابة' : 'Listen'}
                      </button>
                    )}
                  </div>
                  {m.text && <FormattedClinicalText text={m.text} />}
                  {m.actionProposal && (
                    <AiActionConfirmationCard
                      proposal={m.actionProposal}
                      lang={lang}
                      onConfirm={handleConfirmProposal}
                      onCancel={handleCancelProposal}
                    />
                  )}
                  {m.followUpPrompts && m.followUpPrompts.length > 0 && (
                    <div
                      style={{
                        marginTop: '12px',
                        padding: '12px 14px',
                        borderRadius: '14px',
                        background: 'linear-gradient(135deg, #f0fdf4 0%, #e0f2fe 100%)',
                        border: '1.5px solid #138866',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '0.8rem',
                          fontWeight: 900,
                          color: '#0D1F38',
                          marginBottom: '8px',
                        }}
                      >
                        🩺 {isAr ? 'أسئلة الطبيب الذكي التفاعلية لتحديد السبب بدقة (اضغط على حالتك):' : 'Interactive AI Doctor Triage Questions (Tap your case):'}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {m.followUpPrompts.map((fp, idx) => (
                          <button
                            key={idx}
                            type="button"
                            disabled={loading}
                            onClick={() => ask(isAr ? fp.queryAr : fp.queryEn)}
                            style={{
                              padding: '7px 12px',
                              borderRadius: '12px',
                              border: '1.5px solid #0f766e',
                              background: '#ffffff',
                              color: '#0D1F38',
                              fontWeight: 800,
                              fontSize: '0.8rem',
                              cursor: loading ? 'not-allowed' : 'pointer',
                              textAlign: 'right',
                              boxShadow: '0 2px 5px rgba(13, 31, 56, 0.06)',
                            }}
                          >
                            {isAr ? fp.labelAr : fp.labelEn}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {m.links && m.links.length > 0 && (
                    <div
                      className="row wrapRow"
                      style={{
                        gap: '6px',
                        marginTop: '10px',
                        paddingTop: '8px',
                        borderTop: '1px solid #d3e4ea',
                      }}
                    >
                      {m.links.map((l, k) => (
                        <Link
                          key={l.to + k}
                          to={l.to}
                          className="chip"
                          style={{
                            textDecoration: 'none',
                            background: '#ffffff',
                            borderColor: '#0e9aa7',
                            color: '#0a7c87',
                            fontWeight: 700,
                            fontSize: '0.84rem',
                          }}
                        >
                          {/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(pick(l.label, lang)) ? pick(l.label, lang) : `💊 ${pick(l.label, lang)}`}
                        </Link>
                      ))}
                    </div>
                  )}
                  <div className="src" style={{ marginTop: '8px' }}>
                    {t('asstChecked')} {m.date}
                  </div>
                </div>
              );
            }

            const r = m.reply;
            if (!r) return null;
            return (
              <div
                key={m.id || i}
                className={`msg bot ${r.kind === 'text' && (r.tone === 'warn' || r.tone === 'alert') ? 'warn' : ''}`}
                role={r.kind === 'text' && r.tone === 'alert' ? 'alert' : undefined}
              >
                <div
                  className="row"
                  style={{
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '6px',
                  }}
                >
                  <span
                    className="badge"
                    style={{
                      background: '#dcfce7',
                      color: '#166534',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                    }}
                  >
                    ✅ {isAr ? 'إرشادات الطوارئ والسلامة' : 'Verified Safety Protocol'}
                  </span>
                  <button
                    type="button"
                    className="chip"
                    onClick={() => speakText(plainForSpeech, lang)}
                  >
                    🔊 {isAr ? 'اسمع الإجابة' : 'Listen'}
                  </button>
                </div>
                <FormattedClinicalText text={plainForSpeech} />
                <div className="src" style={{ marginTop: '6px' }}>
                  {t('asstChecked')} {m.date}
                </div>
              </div>
            );
          })}

          {uploadProgress !== null && (
            <div className="msg bot loading-msg">
              <div style={{ fontWeight: 700, marginBottom: '4px' }}>
                🔍{' '}
                {isAr
                  ? `بقرألك الصورة وبجهز البيانات (${uploadProgress}%)...`
                  : `Analyzing medical document (${uploadProgress}%)...`}
              </div>
              <div
                style={{
                  height: '6px',
                  background: '#e2e8f0',
                  borderRadius: '999px',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${uploadProgress}%`,
                    height: '100%',
                    background: '#0284c7',
                    transition: 'width 0.25s ease',
                  }}
                />
              </div>
            </div>
          )}

          {loading && uploadProgress === null && (
            <div className="msg bot loading-msg">
              <span className="dot-pulse">● ● ●</span>{' '}
              {isAr ? 'ثانية واحدة بجهزلك الرد...' : 'Preparing response...'}
            </div>
          )}
          <div ref={end} />
        </div>

        {/* Clean Compact Action Chips (2 primary actions + collapsible quick suggestions) */}
        <div className="chips" style={{ marginBottom: '4px' }}>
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
              style={{
                background: sc.isUploadTrigger ? '#e0f2fe' : '#f0fdf4',
                borderColor: sc.isUploadTrigger ? '#0284c7' : '#16a34a',
                color: sc.isUploadTrigger ? '#0369a1' : '#15803d',
                fontWeight: 800,
              }}
            >
              {sc.label}
            </button>
          ))}
        </div>

        <details style={{ marginBottom: '6px' }}>
          <summary
            style={{
              cursor: 'pointer',
              fontSize: '0.8rem',
              fontWeight: 800,
              color: '#0369a1',
              padding: '4px 6px',
              userSelect: 'none',
            }}
          >
            💡 {isAr ? 'اقتراحات وأسئلة سريعة (اضغط للفتح)' : 'Quick Suggestions & FAQs'}
          </summary>
          <div className="chips" style={{ marginTop: '6px' }}>
            {smartActionChips.slice(2).map((sc) => (
              <button
                key={sc.label}
                type="button"
                className="chip"
                onClick={() => ask(sc.prompt)}
                disabled={loading}
                style={{ background: '#f0fdf4', borderColor: '#16a34a', color: '#15803d', fontWeight: 700 }}
              >
                {sc.label}
              </button>
            ))}
            {(CHIPS[lang] || CHIPS.en).slice(0, 4).map((c) => (
              <button key={c} type="button" className="chip" onClick={() => ask(c)} disabled={loading}>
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
          style={{ display: 'none' }}
          onChange={handleFileAttachment}
        />

        <form className="chatform" onSubmit={submit}>
          <button
            type="button"
            className="btn ghost"
            onClick={() => fileInputRef.current?.click()}
            title={
              isAr
                ? 'ارفع صورة روشتة أو تحليل أو تقرير طبي'
                : 'Attach prescription, lab result, or medical report'
            }
            disabled={loading}
          >
            📎
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={toggleVoiceMic}
            title={isAr ? 'اتكلم بالمايك' : 'Speak with microphone'}
            style={{
              background: listening ? '#fee2e2' : undefined,
              borderColor: listening ? '#dc2626' : undefined,
              color: listening ? '#dc2626' : undefined,
            }}
          >
            {listening ? '⏹️' : '🎤'}
          </button>
          <input
            value={q}
            maxLength={2000}
            onChange={(e) => setQ(e.target.value)}
            placeholder={
              isAr
                ? 'اسألني في أي سؤال طبي أو عام أو اطلب أمر بالمصري (سجل حساسية، ظبط منبه، اقرأ تحليل أو روشتة)...'
                : 'Ask a question or give a command (e.g., Add penicillin allergy, Remind me at 8 AM)...'
            }
            aria-label={t('asstPlaceholder')}
            disabled={loading}
          />
          <button className="btn" disabled={loading || !q.trim()}>
            {loading ? '...' : isAr ? 'ابعت' : t('asstSend')}
          </button>
        </form>
      </section>
      <p className="alert">{t('asstScope')}</p>
      <VoiceDoctorCallModal isOpen={voiceCallOpen} onClose={() => setVoiceCallOpen(false)} />
    </main>
  );
}
