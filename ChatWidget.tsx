import Icon from './Icon';
import {
  buildMedicineNameIndex,
  medicineCandidatesFromLinks,
  medicineLinkParts,
  MedicineNameCandidate,
} from './assistantReplyRender';
import { SmartNativeSelect } from './SmartChoiceSelect';
import VoiceDoctorCallModal from './VoiceDoctorCallModal';
import { pick, tr } from './types';
import { useEmergencyLocation, pickCountryName } from './emergencyLocation';
import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useLang } from './i18n';
import { useTheme } from './theme';
import { tryExecuteAssistantCommand } from './assistantCommandRouter';
import { createEmptyChatMemory, recordSuggestedMedsInMemory, tryAnswerLocallyWithMemory } from './localClinicalChatEngine';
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
import { ensureDawayaDatabaseLoaded, findDawayaIndexItemSync, getDawayaClassifiedAlternatives } from './dawayaDrugDatabaseService';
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

const WIDGET_CHIPS: Record<string, string[]> = {
  ar: [
    'هل يعالج المضاد الحيوي نزلات البرد؟',
    'ما خطورة حقنة البرد الشعبية؟',
    'ما أفضل مضاد حيوي لألم الضرس؟',
    'ماذا أفعل إذا نسيت موعد الجرعة؟',
    'هل يبطل اللبن مفعول المضاد الحيوي؟',
  ],
  en: [
    'Do antibiotics treat colds?',
    'Dangers of cold shot mixtures?',
    'Best antibiotic for dental pain?',
    'What if I miss a dose?',
    'Does milk interact with antibiotics?',
  ],
  de: [
    'Helfen Antibiotika bei Erkältung?',
    'Gefahren von Erkältungsspritzen-Mischungen?',
    'Antibiotika bei Zahnschmerzen?',
    'Was tun bei vergessener Dosis?',
    'Wechselwirkung zwischen Milch und Antibiotika?',
  ],
  fr: [
    'Les antibiotiques soignent-ils le rhume ?',
    'Dangers des injections contre le rhume ?',
    'Antibiotique et douleur dentaire ?',
    'Que faire en cas d’oubli de dose ?',
    'Le lait bloque-t-il l’antibiotique ?',
  ],
  es: [
    '¿Los antibióticos curan el resfriado?',
    '¿Peligros de la inyección para el resfriado?',
    '¿Antibiótico para el dolor dental?',
    '¿Qué hacer si olvido una dosis?',
    '¿La leche afecta al antibiótico?',
  ],
};

/** Reply text with catalogue medicine names as tappable links to their pages. */
function LinkedMedicineText({
  text,
  index,
  priority,
  onNavigate,
}: {
  text: string;
  index: Map<string, string>;
  priority: MedicineNameCandidate[];
  onNavigate: () => void;
}) {
  return (
    <>
      {medicineLinkParts(text, index, priority).map((part, i) =>
        part.to ? (
          <Link key={i} to={part.to} className="ds-medlink" onClick={onNavigate}>
            {part.text}
          </Link>
        ) : (
          <span key={i}>{part.text}</span>
        )
      )}
    </>
  );
}

export default function ChatWidget({ initialOpen = null }: { initialOpen?: 'assistant' | 'sos' | null } = {}) {
  const [isOpen, setIsOpen] = useState(initialOpen === 'assistant');
  const { lang, setLang } = useLang();
  const { dark, toggle: toggleTheme } = useTheme();
  const navigate = useNavigate();
  const { indexItems: localDbMeds } = useDawayaDrugDatabase(isOpen);
  const medicineNameIndex = useMemo(() => buildMedicineNameIndex(localDbMeds), [localDbMeds]);
  const chatMemoryRef = useRef(createEmptyChatMemory());
  const location = useLocation();
  const isAr = lang === 'ar';
  const { user } = useAuth();
  const { profile, setProfile } = useSyncedHealthProfile();
  const { schedules, setSchedules, prescriptions, setPrescriptions } = useSyncedSchedules();
  const { emergency, countryName, selectedOverride, setCountryOverride, countriesList } =
    useEmergencyLocation();
  const { items } = useApproved(isOpen);
  const meds = useMemo(() => items ?? [], [items]);
  const passages = useMemo(() => buildPassages(meds), [meds]);

  const { messages: msgs, setMessages: setMsgs } = useSyncedAiConversation(user?.uid);

  const [sosOpen, setSosOpen] = useState(initialOpen === 'sos');
  // The bottom dock can open the assistant or the emergency sheet
  useEffect(() => {
    const openAssistant = () => { setIsOpen(true); setSosOpen(false); };
    const openSos = () => { setSosOpen(true); setIsOpen(false); };
    window.addEventListener('dawaya:open-assistant', openAssistant);
    window.addEventListener('dawaya:open-sos', openSos);
    return () => {
      window.removeEventListener('dawaya:open-assistant', openAssistant);
      window.removeEventListener('dawaya:open-sos', openSos);
    };
  }, []);

  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceCallOpen, setVoiceCallOpen] = useState(false);
  const stopListenRef = useRef<VoiceRecognitionHandle | null>(null);
  const directRecRef = useRef<DirectAudioRecorderHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const smartActionChips = useMemo(() => getSmartAssistantActionChips(lang), [lang]);

  useEffect(() => {
    const onGaming = (e: Event) => {
      if ((e as CustomEvent<{ active: boolean }>).detail?.active) {
        stopSpeech();
        stopListenRef.current?.stop();
        stopListenRef.current = null;
        setListening(false);
        setIsOpen(false);
        setSosOpen(false);
      }
    };
    window.addEventListener('bh:gaming-mode', onGaming);
    return () => window.removeEventListener('bh:gaming-mode', onGaming);
  }, []);

  useEffect(() => {
    return () => {
      stopSpeech();
      stopListenRef.current?.stop();
      stopListenRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      endRef.current?.scrollIntoView({ block: 'nearest'});
    }
  }, [msgs, loading, uploadProgress, isOpen]);

  function dispatchDetectedAction(
    actionIntent: DetectedActionIntent,
    date: string,
    speakReply: boolean,
    customLeadText?: string
  ): boolean {
    if (!actionIntent.matched) return false;

    if (actionIntent.safetyRefusal) {
      const refusalText = isAr
        ? actionIntent.safetyRefusal.messageAr
        : actionIntent.safetyRefusal.messageEn;
      setMsgs((m) => [
        ...m,
        {
          id: `msg-${Date.now()}-refusal`,
          who: 'bot',
          text: refusalText,
          date,
          isAi: true,
        },
      ]);
      setLoading(false);
      if (speakReply) speakText(refusalText, lang);
      return true;
    }

    if (actionIntent.needsClarification) {
      const clarifyText = isAr
        ? actionIntent.clarificationQuestionAr || 'يُرجى إكمال التفاصيل الناقصة وسأتمّها فورًا.'
        : actionIntent.clarificationQuestionEn || 'Please clarify the required details.';
      setMsgs((m) => [
        ...m,
        {
          id: `msg-${Date.now()}-clarify`,
          who: 'bot',
          text: clarifyText,
          date,
          isAi: true,
        },
      ]);
      setLoading(false);
      if (speakReply) speakText(clarifyText, lang);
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
      if (speakReply) speakText(replyText, lang);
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
      if (speakReply) speakText(leadText, lang);
      return true;
    }

    return false;
  }

  async function ask(raw: string, speakReply = false) {
    const text = raw.trim().slice(0, 2000);
    if (!text || loading) return;

    if (text === '__UPLOAD_DOCUMENT__') {
      fileInputRef.current?.click();
      return;
    }

    const date = new Date().toLocaleDateString(isAr ? 'ar-EG': 'en-GB');
    const userMsgId = `msg-${Date.now()}-u`;

    setMsgs((m) => [...m, { id: userMsgId, who: 'me', text, date }]);
    setQ('');
    setLoading(true);

    // 0) Instant local smart command & navigation router (0 AI cost, 0 Firestore reads)
    const cmdRes = tryExecuteAssistantCommand(text, {
      lang,
      setLang,
      dark,
      toggleTheme,
      navigate,
      closeWidget: () => setIsOpen(false),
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
    if (actionIntent.matched && dispatchDetectedAction(actionIntent, date, speakReply)) {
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
      if (speakReply) speakText(extractAnswerPlainText(botMsg, lang), lang);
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

    // 3) Call Conversational AI (speaks Egyptian Colloquial Arabic + can emit [[ACTION_CALL: ...]] for any free-form request!)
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

      const rawAiResponse = await askGemini(enrichedQuestion, history, text);
      const { cleanReplyText, detectedIntent } = extractAiToolCallFromResponse(rawAiResponse);

      if (
        detectedIntent &&
        detectedIntent.matched &&
        dispatchDetectedAction(detectedIntent, date, speakReply, cleanReplyText)
      ) {
        return;
      }

      const finalText = cleanReplyText || rawAiResponse;
      chatMemoryRef.current = recordSuggestedMedsInMemory(chatMemoryRef.current, finalText, localDbMeds);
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
      if (speakReply) speakText(finalText, lang);
      return;
    } catch (err) {
      console.warn('AI fallback in widget:', err);
    }

    // 4) Offline Fallback (uses contextualResult if available, or open-domain Egyptian fallback — NEVER antibiotic-only R.NONE!)
    const colloquialFallback = contextualResult.handledFast
      ? contextualResult.replyText
      : buildOpenEgyptianOfflineFallback(text, lang);
    chatMemoryRef.current = recordSuggestedMedsInMemory(chatMemoryRef.current, colloquialFallback, localDbMeds);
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
    if (speakReply) speakText(colloquialFallback, lang);
  }

  async function handleFileAttachment(e: ChangeEvent<HTMLInputElement>) {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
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

      const leadMsg = isAr
        ? `قرأتلك الصورة اللي رفعتها! ${analysis.extractedSummaryAr}`
        : analysis.extractedSummaryEn;

      setMsgs((m) => [
        ...m,
        {
          id: `msg-${Date.now()}-doc-proposal`,
          who: 'bot',
          text: leadMsg,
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
    } catch {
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
        rec.stopAndSend();
        return;
      }
      stopListenRef.current?.stop();
      stopListenRef.current = null;
      setListening(false);
      return;
    }
    if (!isDirectAudioRecordingSupported()) return;
    directRecRef.current?.cancel();
    setListening(true);
    directRecRef.current = await startDirectAudioRecording({
      autoStopOnSilence: false,
      maxDurationMs: 60000,
      onAudioReady: (audioBase64, audioMimeType) => {
        directRecRef.current = null;
        setListening(false);
        handleDirectAudioMessage(audioBase64, audioMimeType);
      },
      onError: () => {
        directRecRef.current = null;
        setListening(false);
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
    <aside className="chat-widget-root"aria-label="Smart Assistant & Emergency Widget">
      {sosOpen && (
        <div className="chat-popup sos-popup"role="dialog"aria-modal="true">
          <div className="popup-head sos-head">
            <div className="popup-title">
              <span className="head-avatar"></span>
              <div>
                <b>{isAr ? 'طوارئ الحساسية الدوائية والإسعاف': 'Drug Allergy & Emergency SOS'}</b>
                <div className="online-status">
                  <small>{isAr ? 'توجيهات الإسعاف العاجل': 'Urgent Emergency Protocol'}</small>
                </div>
              </div>
            </div>
            <button
              type="button"
              className="close-popup-btn"
              onClick={() => setSosOpen(false)}
              aria-label="Close SOS"
            ><span aria-hidden="true" style={{ fontSize: '1.25rem', lineHeight: 1, fontWeight: 900 }}>×</span></button>
          </div>

          <div className="popup-body stack"style={{ padding: '16px'}}>
            <div className="alert urgent"style={{ margin: 0 }}>
              <strong>
                 {isAr ? 'أعراض الصدمة التحسسية الطارئة (Anaphylaxis):': 'Emergency Anaphylaxis Signs:'}
              </strong>
              <ul style={{ margin: '6px 0 0', paddingInlineStart: '18px', fontSize: '0.9rem'}}>
                <li>
                  {isAr
                    ? 'تورم مفاجئ في الوش أو الشفايف أو اللسان أو الزور.'
                    : 'Sudden swelling of face, lips, tongue, or throat.'}
                </li>
                <li>
                  {isAr
                    ? 'ضيق شديد في النفس أو تزييق في الصدر أو صعوبة في البلع.'
                    : 'Difficulty breathing, wheezing, or trouble swallowing.'}
                </li>
                <li>
                  {isAr
                    ? 'دوخة شديدة أو هبوط حاد أو طفح جلدي في الجسم كله.'
                    : 'Severe dizziness, collapse, or widespread hives.'}
                </li>
              </ul>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                flexWrap: 'wrap',
                background: 'var(--tint, #f1f5f9)',
                border: '1px solid var(--line, #cbd5e1)',
                borderRadius: '10px',
                padding: '8px 10px',
                fontSize: '0.84rem',
              }}
            >
              <span>
                {emergency.flag}{' '}
                <b>
                  {tr(
                    lang,
                    `الدولة: ${countryName}`,
                    `Country: ${countryName}`,
                    `Pays : ${countryName}`,
                    `País: ${countryName}`
                  )}
                </b>
              </span>
              <SmartNativeSelect
                value={selectedOverride}
                onChange={(e) => setCountryOverride(e.target.value)}
                aria-label={tr(
                  lang,
                  'تغيير الدولة لرقم الطوارئ',
                  'Change emergency country',
                  'Changer le pays d’urgence',
                  'Cambiar país de emergencia'
                )}
                style={{
                  padding: '4px 8px',
                  borderRadius: '6px',
                  border: '1px solid var(--line, #cbd5e1)',
                  background: 'var(--card-bg, #fff)',
                  color: 'var(--ink, #12303f)',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  maxWidth: '185px',
                  cursor: 'pointer',
                }}
              >
                <option value="AUTO">
                  {' '}
                  {tr(
                    lang,
                    'تحديد تلقائي للموقع',
                    'Auto-detect location',
                    'Détection auto',
                    'Detección automática'
                  )}
                </option>
                {countriesList.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.flag} {pickCountryName(c, lang)} ({c.number})
                  </option>
                ))}
              </SmartNativeSelect>
            </div>

            <a
              href={`tel:${emergency.number}`}
              className="btn danger"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                fontSize: '1.05rem',
                padding: '12px',
              }}
            >
              {' '}
              {tr(
                lang,
                `كلم الإسعاف فوراً — ${countryName} (${emergency.number})`,
                `Call Emergency Now — ${countryName} (${emergency.number})`,
                `Appeler les urgences — ${countryName} (${emergency.number})`,
                `Llamar a emergencias — ${countryName} (${emergency.number})`
              )}
            </a>

            <Link
              to="/side-effects"
              className="btn ghost"
              onClick={() => setSosOpen(false)}
              style={{ textAlign: 'center'}}
            >
              {' '}
              {isAr
                ? 'افتح دليل الآثار الجانبية وخطوات الإسعاف الكاملة'
                : 'Open Full Side Effects & First-Aid Guide'}
            </Link>
          </div>
        </div>
      )}

      {isOpen && (
        <div className="chat-popup"role="dialog"aria-modal="true">
          <div className="popup-head"style={{ padding: '10px 12px', gap: '8px', flexShrink: 0 }}>
            <div className="popup-title"style={{ minWidth: 0, flex: 1, gap: '8px'}}>
              <span className="head-avatar"style={{ width: '32px', height: '32px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Icon name="sparkles"size={18} /></span>
              <div style={{ minWidth: 0 }}>
                <b style={{ fontSize: '0.9rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'}}>
                  {isAr ? 'مساعد دوايا': 'DAWAYA AI Assistant'}
                </b>
                <div className="online-status">
                  <span className="status-dot"></span>
                  <small style={{ fontSize: '0.72rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'}}>
                    {isAr ? 'قارئ الروشتات والاستشارات الدوائية': 'Rx Reader & Medical AI'}
                  </small>
                </div>
              </div>
            </div>
            <div className="popup-actions"style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
              <button
                type="button"
                className="expand-btn"
                onClick={() => setVoiceCallOpen(true)}
                style={{ background: '#10b981', color: '#ffffff', borderColor: '#059669'}}
                title={isAr ? 'مكالمة صوتية': 'Voice Call'}
                aria-label={isAr ? 'مكالمة صوتية': 'Voice Call'}
              >
                <Icon name="phone"size={15} />
              </button>
              {msgs.length > 0 && (
                <button
                  type="button"
                  className="expand-btn"
                  onClick={() => {
                    stopSpeech();
                    setMsgs([]);
                  }}
                  title={isAr ? 'مسح المحادثة': 'Clear Chat'}
                  aria-label={isAr ? 'مسح المحادثة': 'Clear Chat'}
                >
                  <Icon name="refreshCw"size={15} />
                </button>
              )}
              <Link
                to="/assistant"
                className="expand-btn"
                title={isAr ? 'فتح في صفحة كاملة': 'Full page'}
                onClick={() => setIsOpen(false)}
              >
                ↗
              </Link>
              <button
                type="button"
                className="close-popup-btn"
                onClick={() => {
                  stopSpeech();
                  stopListenRef.current?.stop();
                  stopListenRef.current = null;
                  setListening(false);
                  setIsOpen(false);
                }}
                aria-label="Close chat"
              >
                <Icon name="x"size={16} />
              </button>
            </div>
          </div>

          <div className="popup-body chat"aria-live="polite">
            {msgs.length === 0 && (
              <div className="msg bot">
                {isAr
                  ? 'مرحبًا بك. أنا المساعد الصيدلاني في دوايا. يمكنك سؤالي عن دواء أو جرعة أو تداخل دوائي، أو إضافة معلومة إلى ملفك الصحي، أو ضبط تذكير بالجرعة. أمثلة: «أعاني من حساسية من البنسلين»، «أضف إلى ملفي أنني مصاب بالسكري»، «وزني 75 كيلوغرامًا»، «ذكّرني بجرعة أوجمنتين الساعة 8»، ويمكنك أيضًا إرفاق صورة روشتة من زر المرفقات.'
                  : 'Hello! I am your Personal Health Assistant. Ask me about any antibiotic, upload a prescription/lab image via , or give commands like "Add my penicillin allergy", "Add diabetes to my health profile", or "Remind me to take Augmentin at 8 AM".'}
              </div>
            )}

            {msgs.map((m, i) => {
              if (m.who === 'me') {
                return (
                  <div key={m.id || i} className="msg me">
                    {m.attachmentPreviewUrl && (
                      <div style={{ marginBottom: '6px'}}>
                        <img
                          src={m.attachmentPreviewUrl}
                          alt={m.attachmentFileName || 'Attachment'}
                          style={{
                            maxWidth: '180px',
                            maxHeight: '130px',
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

              const plainText = extractAnswerPlainText(m, lang);

              if (m.isAi && (m.text || m.actionProposal)) {
                return (
                  <div key={m.id || i} className="msg bot ai-reply">
                    <div
                      className="row"
                      style={{
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: '4px',
                      }}
                    >
                      <div className="ai-badge">
                        {m.actionProposal
                          ? isAr
                            ? 'إجراء جاهز للتأكيد في حسابك'
                            : 'Proposed Health Action'
                          : m.isSystemActionResult
                            ? isAr
                              ? 'من ملفك الصحي'
                              : 'Saved Patient Record'
                            : isAr
                              ? 'المساعد الصيدلاني'
                              : 'AI Health Assistant'}
                      </div>
                      {plainText && (
                        <button
                          type="button"
                          className="chip"
                          onClick={() => speakText(plainText, lang)}
                        >{isAr ? 'استمع' : 'Listen'}</button>
                      )}
                    </div>
                    {m.text && (
                      <div className="ai-text"style={{ whiteSpace: 'pre-line', lineHeight: 1.7 }}>
                        <LinkedMedicineText
                          text={cleanAssistantMarkdown(m.text)}
                          index={medicineNameIndex}
                          priority={medicineCandidatesFromLinks(m.links)}
                          onNavigate={() => setIsOpen(false)}
                        />
                      </div>
                    )}
                    {m.actionProposal && (
                      <AiActionConfirmationCard
                        proposal={m.actionProposal}
                        lang={lang}
                        onConfirm={handleConfirmProposal}
                        onCancel={handleCancelProposal}
                        onCloseWidget={() => setIsOpen(false)}
                      />
                    )}
                    {m.followUpPrompts && m.followUpPrompts.length > 0 && (
                    <div
                      style={{
                        marginTop: '12px',
                        padding: '12px 14px',
                        borderRadius: '14px',
                        background: 'var(--ai-triage-bg)',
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
                         {isAr ? 'أسئلة الطبيب الذكي التفاعلية لتحديد السبب بدقة (اضغط على حالتك):': 'Interactive AI Doctor Triage Questions (Tap your case):'}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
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
                              background: 'var(--ai-triage-chip-bg)',
                              color: '#0D1F38',
                              fontWeight: 800,
                              fontSize: '0.8rem',
                              cursor: loading ? 'not-allowed': 'pointer',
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
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: '6px',
                          marginTop: '10px',
                          paddingTop: '8px',
                          borderTop: '1px solid rgba(19, 136, 102, 0.2)',
                        }}
                      >
                        {m.links.map((l, k) => {
                          const lbl = pick(l.label, lang);
                          const hasEmoji = /^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(lbl);
                          return (
                            <Link
                              key={l.to + k}
                              to={l.to}
                              onClick={() => setIsOpen(false)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                padding: '6px 12px',
                                borderRadius: '18px',
                                background: 'linear-gradient(135deg, #0D1F38 0%, #138866 100%)',
                                color: '#ffffff',
                                fontWeight: 800,
                                fontSize: '0.78rem',
                                textDecoration: 'none',
                                boxShadow: '0 2px 6px rgba(13, 31, 56, 0.15)',
                              }}
                            >
                              {hasEmoji ? lbl : `${lbl}`}
                            </Link>
                          );
                        })}
                      </div>
                    )}
                    <div className="src">{m.date}</div>
                  </div>
                );
              }

              const r = m.reply;
              if (!r) return null;
              return (
                <div
                  key={m.id || i}
                  className={`msg bot ${r.kind === 'text'&& (r.tone === 'warn'|| r.tone === 'alert') ? 'warn': ''}`}
                  role={r.kind === 'text'&& r.tone === 'alert'? 'alert': undefined}
                >
                  <div
                    className="row"
                    style={{
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: '6px',
                    }}
                  >
                    <p style={{ margin: 0, whiteSpace: 'pre-line', lineHeight: 1.7 }}>
                      <LinkedMedicineText
                        text={cleanAssistantMarkdown(plainText)}
                        index={medicineNameIndex}
                        priority={medicineCandidatesFromLinks(r.kind === 'text' ? r.links : undefined)}
                        onNavigate={() => setIsOpen(false)}
                      />
                    </p>
                    <button
                      type="button"
                      className="chip"
                      onClick={() => speakText(plainText, lang)}
                    >{isAr ? 'استمع' : 'Listen'}</button>
                  </div>
                </div>
              );
            })}

            {uploadProgress !== null && (
              <div className="msg bot loading-msg">
                <div style={{ fontWeight: 700, marginBottom: '4px'}}>
                  {' '}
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
                <span className="dot-pulse">  </span>{' '}
                {isAr ? 'جارٍ تجهيز الرد…': 'Processing...'}
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Single-row horizontal scrollable quick actions so chat messages have full height */}
          <div
            className="popup-chips"
            style={{
              display: 'flex',
              flexWrap: 'nowrap',
              overflowX: 'auto',
              padding: '6px 10px',
              gap: '6px',
              flexShrink: 0,
            }}
          >
            {smartActionChips.slice(0, 3).map((sc) => (
              <button
                key={sc.label}
                type="button"
                className="chip"
                onClick={() => ask(sc.prompt)}
                disabled={loading}
                style={{
                  background: sc.isUploadTrigger ? '#e0f2fe': '#f0fdf4',
                  borderColor: sc.isUploadTrigger ? '#0284c7': '#16a34a',
                  color: sc.isUploadTrigger ? '#0369a1': '#15803d',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  fontSize: '0.76rem',
                  padding: '4px 10px',
                }}
              >
                {sc.label}
              </button>
            ))}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple accept="image/jpeg,image/png,image/webp,application/pdf"
            style={{ display: 'none'}}
            onChange={handleFileAttachment}
          />

          <form className="popup-form"onSubmit={submit}>
            <button
              type="button"
              className="btn ghost"
              onClick={() => fileInputRef.current?.click()}
              title={
                isAr
                  ? 'إرفاق صورة روشتة أو تحليل أو تقرير طبي'
                  : 'Attach prescription, lab result, or medical report'
              }
              disabled={loading}
              style={{ padding: '6px 10px'}}
              aria-label={isAr ? 'إرفاق صورة أو ملف': 'Attach a file'}
            >
              <Icon name="paperclip"size={16} />
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={toggleVoiceMic}
              title={isAr ? 'التسجيل الصوتي': 'Speak'}
              style={{
                padding: '6px 10px',
                background: listening ? '#fee2e2': undefined,
                color: listening ? '#dc2626': undefined,
              }}
            >
              {listening ? <Icon name="square"size={15} /> : <Icon name="mic"size={15} />}
            </button>
            <input
              value={q}
              maxLength={2000}
              onChange={(e) => setQ(e.target.value)}
              placeholder={
                listening
                  ? isAr
                    ? 'جارٍ الاستماع… تحدّث الآن'
                    : 'Listening...'
                  : isAr
                    ? 'اكتب سؤالك أو طلبك: دواء، تحليل، حساسية، أو موعد جرعة…'
                    : 'Ask or command (e.g., Add penicillin allergy)...'
              }
              aria-label="Ask assistant"
              disabled={loading}
            />
            <button className="btn"disabled={loading || !q.trim()}>
              {loading ? '...': isAr ? 'ابعت': 'Send'}
            </button>
          </form>
        </div>
      )}
      <VoiceDoctorCallModal isOpen={voiceCallOpen} onClose={() => setVoiceCallOpen(false)} />
    </aside>
  );
}
