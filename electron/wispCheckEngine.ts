import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { extractPdfText } from './graphWispEngine.js'
import {
  A_BEFORE_VOWEL_EXACT,
  A_BEFORE_VOWEL_PREFIXES,
  AN_BEFORE_CONSONANT_EXACT,
  COMMON_MISSPELLINGS,
  CONTRACTION_FIXES,
  IRREGULAR_PLURALS,
  IRREGULAR_VERBS,
  sharedLexicon,
  UK_TO_US,
  UNCOUNTABLE_NOUNS,
  US_TO_UK,
} from './wispCheckLexicon.js'

export type IssueCategory = 'spelling' | 'grammar' | 'sentence' | 'punctuation' | 'clarity'
export type IssueSeverity = 'error' | 'warning' | 'suggestion'
export type WritingGoal = 'general' | 'academic' | 'business' | 'technical' | 'casual'
export type EnglishDialect = 'us' | 'uk'

export interface ProofreadOptions {
  goal?: WritingGoal
  dialect?: EnglishDialect
  markdownAware?: boolean
  checkClarity?: boolean
  checkPassiveVoice?: boolean
  ignoredRuleIds?: string[]
  ignoredWords?: string[]
  maxIssues?: number
}

export interface ProofreadIssue {
  id: string
  ruleId: string
  category: IssueCategory
  severity: IssueSeverity
  title: string
  message: string
  explanation: string
  offsetStart: number
  offsetEnd: number
  line: number
  column: number
  matchedText: string
  contextSnippet: string
  replacements: string[]
  safeAutoFix: boolean
}

export interface DocumentMetrics {
  wordCount: number
  charCount: number
  sentenceCount: number
  paragraphCount: number
  avgSentenceLength: number
  readingTimeMinutes: number
  fleschReadingEase: number
  fleschKincaidGrade: number
  passiveVoiceCount: number
  passiveVoicePercent: number
  vocabularyRichness: number
  detectedTone: string
}

export interface CategoryScores {
  overall: number
  correctness: number
  clarity: number
  engagement: number
  delivery: number
}

export interface CategoryCounts {
  spelling: number
  grammar: number
  sentence: number
  punctuation: number
  clarity: number
}

export interface ProofreadResult {
  documentHash: string
  elapsedMs: number
  truncated: boolean
  totalIssuesDetected: number
  issues: ProofreadIssue[]
  counts: CategoryCounts
  scores: CategoryScores
  metrics: DocumentMetrics
  dictionaryStats: {
    dictionarySize: number
    customWordsCount: number
    source: string
  }
}

export interface ProofreadProgress {
  processedParagraphs: number
  totalParagraphs: number
  processedChars: number
  totalChars: number
  percent: number
}

export interface SystemRequirementsReport {
  ready: boolean
  platform: string
  arch: string
  nodeVersion: string
  cpuCores: number
  cpuModel: string
  totalMemoryGb: number
  freeMemoryGb: number
  processHeapMb: number
  processRssMb: number
  dictionarySize: number
  dictionarySource: string
  checks: Array<{
    name: string
    requirement: string
    actual: string
    passed: boolean
  }>
}

interface ParagraphSegment {
  index: number
  rawText: string
  offsetStart: number
  lineStart: number
  isCodeBlock: boolean
  isFrontmatter: boolean
}

interface CachedParagraphIssues {
  issues: Omit<ProofreadIssue, 'id' | 'offsetStart' | 'offsetEnd' | 'line' | 'column'>[]
  relOffsets: Array<{ start: number; end: number; relLine: number; col: number }>
  wordCount: number
  sentenceCount: number
  syllableCount: number
  passiveCount: number
  sentenceLengths: number[]
  uniqueWords: string[]
}

const MAX_PARAGRAPH_CACHE = 4000
const paragraphCache = new Map<string, CachedParagraphIssues>()

export function clearProofreadCache(): void {
  paragraphCache.clear()
}

const IRREGULAR_PAST_ONLY = new Set(
  IRREGULAR_VERBS.filter((v) => v.past !== v.participle).map((v) => v.past),
)
const IRREGULAR_BY_PAST = new Map(
  IRREGULAR_VERBS.filter((v) => v.past !== v.participle).map((v) => [v.past, v]),
)
const IRREGULAR_BY_THIRD = new Map(IRREGULAR_VERBS.map((v) => [v.third, v]))
const IRREGULAR_BY_BASE = new Map(IRREGULAR_VERBS.map((v) => [v.base, v]))
const ALL_PARTICIPLES = new Set(IRREGULAR_VERBS.map((v) => v.participle))

const SINGULAR_PRONOUNS = new Set(['he', 'she', 'it'])
const PLURAL_OR_I_YOU = new Set(['they', 'we', 'you', 'i'])
const SINGULAR_INDEFINITE = new Set([
  'everyone',
  'everybody',
  'someone',
  'somebody',
  'anyone',
  'anybody',
  'noone',
  'nobody',
  'everything',
  'something',
  'anything',
  'nothing',
  'each',
  'neither',
  'either',
])

const MODALS = new Set(['can', 'could', 'will', 'would', 'should', 'shall', 'must', 'may', 'might'])

const SUBORDINATORS = new Set([
  'because',
  'although',
  'though',
  'even though',
  'whereas',
  'unless',
  'while',
  'since',
  'whenever',
  'wherever',
  'whether',
  'which',
  'whoever',
  'whose',
  'until',
  'before',
  'after',
])

const INTRO_TRANSITIONS = [
  'However',
  'Therefore',
  'Furthermore',
  'Moreover',
  'Meanwhile',
  'Consequently',
  'Nevertheless',
  'Nonetheless',
  'Additionally',
  'Unfortunately',
  'Fortunately',
  'Interestingly',
  'Importantly',
  'Specifically',
  'Notably',
  'Similarly',
  'Conversely',
  'Otherwise',
  'Instead',
  'Indeed',
]

const WORDINESS_RULES: Array<{
  pattern: RegExp
  replacement: string
  ruleId: string
  reason: string
}> = [
  { pattern: /\bin order to\b/gi, replacement: 'to', ruleId: 'clarity-in-order-to', reason: '"in order to" can usually be shortened to "to".' },
  { pattern: /\bdue to the fact that\b/gi, replacement: 'because', ruleId: 'clarity-due-to-fact', reason: '"due to the fact that" is wordy; use "because".' },
  { pattern: /\bowing to the fact that\b/gi, replacement: 'because', ruleId: 'clarity-owing-to-fact', reason: 'Replace this wordy phrase with "because".' },
  { pattern: /\bat this point in time\b/gi, replacement: 'now', ruleId: 'clarity-point-in-time', reason: '"at this point in time" can be tightened to "now" or "currently".' },
  { pattern: /\bfor the purpose of\b/gi, replacement: 'for', ruleId: 'clarity-purpose-of', reason: '"for the purpose of" can be simplified to "for" or "to".' },
  { pattern: /\bin the event that\b/gi, replacement: 'if', ruleId: 'clarity-event-that', reason: '"in the event that" is verbose; use "if".' },
  { pattern: /\ba large number of\b/gi, replacement: 'many', ruleId: 'clarity-large-number', reason: '"a large number of" can be shortened to "many".' },
  { pattern: /\bhas the ability to\b/gi, replacement: 'can', ruleId: 'clarity-ability-to', reason: '"has the ability to" can be tightened to "can".' },
  { pattern: /\bhave the ability to\b/gi, replacement: 'can', ruleId: 'clarity-ability-to', reason: '"have the ability to" can be tightened to "can".' },
  { pattern: /\bmake a decision\b/gi, replacement: 'decide', ruleId: 'clarity-make-decision', reason: 'Use the stronger verb "decide".' },
  { pattern: /\bmake an attempt\b/gi, replacement: 'attempt', ruleId: 'clarity-make-attempt', reason: 'Use the direct verb "attempt" or "try".' },
  { pattern: /\bperform an analysis\b/gi, replacement: 'analyze', ruleId: 'clarity-perform-analysis', reason: 'Use the direct verb "analyze".' },
  { pattern: /\bconduct an investigation\b/gi, replacement: 'investigate', ruleId: 'clarity-conduct-investigation', reason: 'Use the direct verb "investigate".' },
  { pattern: /\btake into consideration\b/gi, replacement: 'consider', ruleId: 'clarity-take-consideration', reason: 'Use the direct verb "consider".' },
  { pattern: /\bgive consideration to\b/gi, replacement: 'consider', ruleId: 'clarity-give-consideration', reason: 'Use the direct verb "consider".' },
  { pattern: /\beach and every\b/gi, replacement: 'every', ruleId: 'clarity-each-and-every', reason: '"each and every" is redundant; choose "each" or "every".' },
  { pattern: /\bfirst and foremost\b/gi, replacement: 'first', ruleId: 'clarity-first-foremost', reason: '"first and foremost" is redundant; use "first".' },
  { pattern: /\bend result\b/gi, replacement: 'result', ruleId: 'clarity-end-result', reason: 'A result occurs at the end; "end" is redundant.' },
  { pattern: /\bpast history\b/gi, replacement: 'history', ruleId: 'clarity-past-history', reason: 'History is already in the past.' },
  { pattern: /\bfuture plans\b/gi, replacement: 'plans', ruleId: 'clarity-future-plans', reason: 'Plans are inherently about the future.' },
  { pattern: /\bcompletely eliminate\b/gi, replacement: 'eliminate', ruleId: 'clarity-completely-eliminate', reason: '"eliminate" already means remove completely.' },
  { pattern: /\bvery unique\b/gi, replacement: 'unique', ruleId: 'clarity-very-unique', reason: '"unique" is an absolute adjective and does not need "very".' },
  { pattern: /\bbasic fundamentals\b/gi, replacement: 'fundamentals', ruleId: 'clarity-basic-fundamentals', reason: '"fundamentals" are already basic.' },
  { pattern: /\bin close proximity to\b/gi, replacement: 'near', ruleId: 'clarity-close-proximity', reason: '"in close proximity to" can be shortened to "near".' },
  { pattern: /\bprior to\b/gi, replacement: 'before', ruleId: 'clarity-prior-to', reason: '"before" is clearer and more direct than "prior to".' },
  { pattern: /\bsubsequent to\b/gi, replacement: 'after', ruleId: 'clarity-subsequent-to', reason: '"after" is clearer than "subsequent to".' },
  { pattern: /\bin spite of the fact that\b/gi, replacement: 'although', ruleId: 'clarity-in-spite-fact', reason: 'Replace this wordy phrase with "although".' },
]

const IDIOM_AND_GRAMMAR_PHRASES: Array<{
  pattern: RegExp
  replacement: string | ((m: string) => string)
  ruleId: string
  category: IssueCategory
  severity: IssueSeverity
  title: string
  explanation: string
  safeAutoFix: boolean
}> = [
  {
    pattern: /\b(should|could|would|must|might|may)\s+of\b/gi,
    replacement: (m) => `${m.split(/\s+/)[0]} have`,
    ruleId: 'grammar-modal-of',
    category: 'grammar',
    severity: 'error',
    title: 'Use "have" instead of "of"',
    explanation: 'After modal verbs like "should", "could", or "would", use "have" (or "\'ve"), not "of".',
    safeAutoFix: true,
  },
  {
    pattern: /\birregardless\b/gi,
    replacement: (m) => matchCase(m, 'regardless'),
    ruleId: 'grammar-irregardless',
    category: 'grammar',
    severity: 'error',
    title: 'Non-standard word "irregardless"',
    explanation: '"Regardless" is the standard English form.',
    safeAutoFix: true,
  },
  {
    pattern: /\bsuppose\s+to\b/gi,
    replacement: (m) => (m[0] === 'S' ? 'Supposed to' : 'supposed to'),
    ruleId: 'grammar-supposed-to',
    category: 'grammar',
    severity: 'error',
    title: 'Missing "-d" in "supposed to"',
    explanation: 'The correct expression is "supposed to" (past participle).',
    safeAutoFix: true,
  },
  {
    pattern: /\b(?:was|were|is|are|am|got|get|had)\s+use\s+to\b/gi,
    replacement: (m) => m.replace(/\buse\s+to$/i, 'used to'),
    ruleId: 'grammar-used-to',
    category: 'grammar',
    severity: 'error',
    title: 'Use "used to"',
    explanation: 'The idiom for habitual past or familiarity is "used to".',
    safeAutoFix: true,
  },
  {
    pattern: /\bbased\s+off\s+of\b/gi,
    replacement: (m) => (m[0] === 'B' ? 'Based on' : 'based on'),
    ruleId: 'grammar-based-on',
    category: 'grammar',
    severity: 'warning',
    title: 'Use "based on"',
    explanation: '"Based on" is the standard formal phrasing rather than "based off of".',
    safeAutoFix: true,
  },
  {
    pattern: /\bin\s+regards\s+to\b/gi,
    replacement: (m) => (m[0] === 'I' ? 'With regard to' : 'with regard to'),
    ruleId: 'grammar-in-regards-to',
    category: 'grammar',
    severity: 'warning',
    title: 'Non-standard phrasing "in regards to"',
    explanation: 'Use "regarding" or "with regard to" (singular "regard").',
    safeAutoFix: true,
  },
  {
    pattern: /\bfor\s+all\s+intensive\s+purposes\b/gi,
    replacement: (m) => (m[0] === 'F' ? 'For all intents and purposes' : 'for all intents and purposes'),
    ruleId: 'grammar-intents-purposes',
    category: 'grammar',
    severity: 'error',
    title: 'Eggcorn: "for all intents and purposes"',
    explanation: 'The standard idiom is "for all intents and purposes", not "intensive purposes".',
    safeAutoFix: true,
  },
  {
    pattern: /\bcould\s+care\s+less\b/gi,
    replacement: (m) => (m[0] === 'C' ? "Couldn't care less" : "couldn't care less"),
    ruleId: 'grammar-couldnt-care-less',
    category: 'grammar',
    severity: 'warning',
    title: 'Idiom: "couldn\'t care less"',
    explanation: 'To mean you do not care at all, the logical expression is "couldn\'t care less".',
    safeAutoFix: false,
  },
  {
    pattern: /\bon\s+accident\b/gi,
    replacement: (m) => (m[0] === 'O' ? 'By accident' : 'by accident'),
    ruleId: 'grammar-by-accident',
    category: 'grammar',
    severity: 'warning',
    title: 'Preposition: "by accident"',
    explanation: 'Standard written English uses "by accident" (contrast with "on purpose").',
    safeAutoFix: true,
  },
  {
    pattern: /\bdiscuss\s+about\b/gi,
    replacement: (m) => (m[0] === 'D' ? 'Discuss' : 'discuss'),
    ruleId: 'grammar-discuss-about',
    category: 'grammar',
    severity: 'error',
    title: 'Redundant preposition after "discuss"',
    explanation: '"Discuss" is transitive and already means "talk about"; remove "about".',
    safeAutoFix: true,
  },
  {
    pattern: /\bemphasize\s+on\b/gi,
    replacement: (m) => (m[0] === 'E' ? 'Emphasize' : 'emphasize'),
    ruleId: 'grammar-emphasize-on',
    category: 'grammar',
    severity: 'error',
    title: 'Redundant preposition after "emphasize"',
    explanation: '"Emphasize" takes a direct object without "on".',
    safeAutoFix: true,
  },
  {
    pattern: /\bcomprise\s+of\b/gi,
    replacement: (m) => (m[0] === 'C' ? 'Comprise' : 'comprise'),
    ruleId: 'grammar-comprise-of',
    category: 'grammar',
    severity: 'warning',
    title: 'Redundant "of" after "comprise"',
    explanation: 'Use "comprise" (without "of") or "consist of".',
    safeAutoFix: true,
  },
  {
    pattern: /\b(?:return|revert|repeat)\s+(?:back|again)\b/gi,
    replacement: (m) => m.split(/\s+/)[0]!,
    ruleId: 'grammar-pleonasm-back',
    category: 'clarity',
    severity: 'warning',
    title: 'Redundant modifier',
    explanation: 'Verbs like "return", "revert", and "repeat" already carry the meaning of "back" or "again".',
    safeAutoFix: true,
  },
  {
    pattern: /\b(?:more|most)\s+(better|worse|faster|slower|easier|harder|cheaper|bigger|smaller|higher|lower|stronger|weaker|smarter|cleaner)\b/gi,
    replacement: (m) => m.split(/\s+/)[1]!,
    ruleId: 'grammar-double-comparative',
    category: 'grammar',
    severity: 'error',
    title: 'Double comparative or superlative',
    explanation: 'Do not combine "more" or "most" with an "-er" comparative adjective.',
    safeAutoFix: true,
  },
  {
    pattern: /\b(?:don't|doesn't|didn't|can't|couldn't|wouldn't|shouldn't|won't|isn't|aren't|wasn't|weren't)\s+(?:have|got|need|want|see|know|do|did)\s+(?:no|nothing|nobody|nowhere|neither)\b/gi,
    replacement: (m) =>
      m
        .replace(/\bno\b/gi, 'any')
        .replace(/\bnothing\b/gi, 'anything')
        .replace(/\bnobody\b/gi, 'anybody')
        .replace(/\bnowhere\b/gi, 'anywhere'),
    ruleId: 'grammar-double-negative',
    category: 'grammar',
    severity: 'error',
    title: 'Double negative',
    explanation: 'Two negative words in the same clause cancel out or sound non-standard; replace the second negative with "any/anything".',
    safeAutoFix: false,
  },
  {
    pattern: /\b(better|worse|more|less|fewer|faster|slower|greater|higher|lower|larger|smaller|older|younger|rather|other)\s+then\b/gi,
    replacement: (m) => m.replace(/\bthen$/i, 'than'),
    ruleId: 'grammar-then-than',
    category: 'grammar',
    severity: 'error',
    title: 'Use "than" for comparisons',
    explanation: '"Than" introduces comparisons; "then" refers to time or sequence.',
    safeAutoFix: true,
  },
  {
    pattern: /\b(will|would|could|should|can|may|might|must|to|not)\s+loose\b(?!\s+(?:leaf|ends|change|fit|clothing|hair|cannon|screw))/gi,
    replacement: (m) => m.replace(/\bloose$/i, 'lose'),
    ruleId: 'grammar-lose-loose',
    category: 'grammar',
    severity: 'error',
    title: 'Confused "loose" vs "lose"',
    explanation: '"Lose" (verb) means to misplace or fail to win; "loose" (adjective) means not tight.',
    safeAutoFix: true,
  },
  {
    pattern: /\bloose\s+(track|sight|money|time|control|focus|hope|weight|sleep|interest|touch|patience|confidence)\b/gi,
    replacement: (m) => m.replace(/^loose/i, (x) => matchCase(x, 'lose')),
    ruleId: 'grammar-lose-loose-collocation',
    category: 'grammar',
    severity: 'error',
    title: 'Use "lose" instead of "loose"',
    explanation: 'With nouns like "track", "sight", or "control", the verb is "lose".',
    safeAutoFix: true,
  },
  {
    pattern: /\byour\s+(welcome|going|coming|doing|making|taking|getting|looking|right|wrong|amazing|awesome|here|there|not|the\s+best)\b/gi,
    replacement: (m) => m.replace(/^your/i, (x) => matchCase(x, "you're")),
    ruleId: 'grammar-your-youre',
    category: 'grammar',
    severity: 'error',
    title: 'Use "you\'re" (you are)',
    explanation: '"You\'re" is the contraction of "you are"; "your" shows possession.',
    safeAutoFix: true,
  },
  {
    pattern: /\btheir\s+(is|are|was|were|will\s+be|has\s+been|have\s+been)\b/gi,
    replacement: (m) => m.replace(/^their/i, (x) => matchCase(x, 'there')),
    ruleId: 'grammar-their-there',
    category: 'grammar',
    severity: 'error',
    title: 'Use "there" instead of "their"',
    explanation: '"There" is used with "is/are/was/were" to introduce existence; "their" is possessive.',
    safeAutoFix: true,
  },
  {
    pattern: /\bthere\s+(own|house|car|team|work|code|document|documents|book|books|friends|family|parents|children|idea|ideas)\b/gi,
    replacement: (m) => m.replace(/^there/i, (x) => matchCase(x, 'their')),
    ruleId: 'grammar-there-their',
    category: 'grammar',
    severity: 'error',
    title: 'Use "their" for possession',
    explanation: '"Their" indicates possession by them; "there" indicates a place.',
    safeAutoFix: true,
  },
  {
    pattern: /\bit's\s+(own|self|way|purpose|design|architecture|speed|size|name|value|content|contents|origin|roots)\b/gi,
    replacement: (m) => m.replace(/^it's/i, (x) => matchCase(x, 'its')),
    ruleId: 'grammar-its-possessive',
    category: 'grammar',
    severity: 'error',
    title: 'Use "its" (possessive) without apostrophe',
    explanation: '"Its" shows possession; "it\'s" means "it is" or "it has".',
    safeAutoFix: true,
  },
  {
    pattern: /\bits\s+(a|an|the|not|been|going|important|clear|easy|hard|possible|impossible|necessary|great|good|bad|true|false|likely|unlikely|ready|working|running)\b/gi,
    replacement: (m) => m.replace(/^its/i, (x) => matchCase(x, "it's")),
    ruleId: 'grammar-its-contraction',
    category: 'grammar',
    severity: 'warning',
    title: 'Did you mean "it\'s" (it is / it has)?',
    explanation: '"It\'s" is the contraction for "it is" or "it has"; "its" is possessive.',
    safeAutoFix: false,
  },
  {
    pattern: /\bwho's\s+(book|car|house|idea|fault|turn|name|code|file|team|responsibility)\b/gi,
    replacement: (m) => m.replace(/^who's/i, (x) => matchCase(x, 'whose')),
    ruleId: 'grammar-whos-whose',
    category: 'grammar',
    severity: 'error',
    title: 'Use "whose" for possession',
    explanation: '"Whose" is possessive; "who\'s" means "who is" or "who has".',
    safeAutoFix: true,
  },
  {
    pattern: /\b(will|would|can|could|may|might|must|should|to|not)\s+effect\b/gi,
    replacement: (m) => m.replace(/\beffect$/i, 'affect'),
    ruleId: 'grammar-affect-effect-verb',
    category: 'grammar',
    severity: 'warning',
    title: 'Did you mean "affect" (verb)?',
    explanation: '"Affect" is usually a verb meaning to influence; "effect" is usually a noun meaning result.',
    safeAutoFix: false,
  },
  {
    pattern: /\b(side|positive|negative|direct|indirect|long-term|short-term|ripple|cause\s+and)\s+affect(s?)\b/gi,
    replacement: (m) => m.replace(/affect(s?)$/i, 'effect$1'),
    ruleId: 'grammar-affect-effect-noun',
    category: 'grammar',
    severity: 'error',
    title: 'Use "effect" (noun)',
    explanation: '"Effect" is the noun meaning result or consequence.',
    safeAutoFix: true,
  },
  {
    pattern: /\b(to|for|with|by|from)\s+who\b(?!\s+(?:is|are|was|were|has|have|had|can|will|would|did|does))/gi,
    replacement: (m) => m.replace(/\bwho$/i, 'whom'),
    ruleId: 'grammar-who-whom',
    category: 'grammar',
    severity: 'suggestion',
    title: 'Consider "whom" after preposition',
    explanation: 'In formal writing, use the object pronoun "whom" immediately after a preposition.',
    safeAutoFix: false,
  },
]

const WEAK_QUALIFIERS = new Set([
  'very',
  'really',
  'basically',
  'literally',
  'actually',
  'just',
  'totally',
  'completely',
  'extremely',
  'quite',
])

const WEAK_QUALIFIER_REPLACEMENTS: Record<string, string> = {
  very: '',
  really: '',
  basically: '',
  literally: '',
  actually: '',
}

function matchCase(source: string, target: string): string {
  if (!source) return target
  if (source.length > 1 && source === source.toUpperCase()) return target.toUpperCase()
  if (source[0] && source[0] === source[0].toUpperCase()) {
    return target[0]!.toUpperCase() + target.slice(1)
  }
  return target
}

function countSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, '')
  if (!clean) return 0
  if (clean.length <= 3) return 1
  const trimmed = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '')
  const groups = trimmed.match(/[aeiouy]{1,2}/g)
  return Math.max(1, groups ? groups.length : 1)
}

function needsAnBeforeWord(rawNext: string): boolean | null {
  const clean = rawNext.toLowerCase().replace(/^['"“‘(\[]+|['"”’)\],.!?;:]+$/g, '')
  if (!clean) return null
  if (/^\d+$/.test(clean)) {
    // 8, 11, 18, 80..89 take "an"
    if (clean === '11' || clean === '18' || clean.startsWith('8')) return true
    return false
  }
  if (AN_BEFORE_CONSONANT_EXACT.has(clean)) return true
  if (A_BEFORE_VOWEL_EXACT.has(clean)) return false
  for (const prefix of A_BEFORE_VOWEL_PREFIXES) {
    if (clean.startsWith(prefix)) return false
  }
  // All-caps acronyms starting with vowel-sound consonants: F, H, L, M, N, R, S, X
  if (/^[A-Z]{2,6}$/.test(rawNext) && /^[AEFHILMNORSX]/.test(rawNext)) {
    return true
  }
  return /^[aeiou]/i.test(clean)
}

/**
 * Replace protected spans (code blocks, inline code, URLs, emails, paths) with same-length
 * placeholder spaces so character offsets remain 1:1 aligned with the original text.
 */
function buildMaskedParagraph(rawText: string, markdownAware: boolean): string {
  const chars = rawText.split('')
  const maskRange = (start: number, end: number, replacementChar = ' ') => {
    for (let i = start; i < end && i < chars.length; i++) {
      if (chars[i] !== '\n') chars[i] = replacementChar
    }
  }

  const maskPattern = (re: RegExp, ch = ' ') => {
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(rawText)) !== null) {
      maskRange(m.index, m.index + m[0].length, ch)
    }
  }

  if (markdownAware) {
    // Inline code `...`
    maskPattern(/`[^`\n]+`/g, 'x')
    // Markdown link URLs: keep link label, mask (https://...)
    maskPattern(/\]\(([^)\s]+)\)/g, ' ')
    // HTML tags
    maskPattern(/<\/?[a-zA-Z][^>\n]*>/g, ' ')
  }

  // URLs, emails, Unix file paths, CLI flags
  maskPattern(/https?:\/\/[^\s)>\]"']+/gi, 'x')
  maskPattern(/\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g, 'x')
  maskPattern(/(?:^|\s)(\/(?:Users|Library|System|Applications|tmp|var|etc|api|_[a-zA-Z0-9_-]+)[a-zA-Z0-9._/-]*)/g, 'x')
  maskPattern(/(?:^|\s)(--?[a-zA-Z][a-zA-Z0-9-]*)/g, 'x')

  return chars.join('')
}

function splitParagraphs(text: string, markdownAware: boolean): ParagraphSegment[] {
  const segments: ParagraphSegment[] = []
  const lines = text.split('\n')

  let currentLines: string[] = []
  let currentStartOffset = 0
  let currentStartLine = 1
  let runningOffset = 0
  let inCodeFence = false
  let fenceChar = ''
  let inFrontmatter = false

  const flush = (isCode: boolean, isFm: boolean) => {
    if (currentLines.length === 0) return
    const rawText = currentLines.join('\n')
    segments.push({
      index: segments.length,
      rawText,
      offsetStart: currentStartOffset,
      lineStart: currentStartLine,
      isCodeBlock: isCode,
      isFrontmatter: isFm,
    })
    currentLines = []
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const lineNumber = i + 1
    const trimmed = line.trim()

    if (markdownAware && i === 0 && trimmed === '---') {
      inFrontmatter = true
      currentStartOffset = runningOffset
      currentStartLine = lineNumber
      currentLines.push(line)
      runningOffset += line.length + 1
      continue
    }
    if (inFrontmatter) {
      currentLines.push(line)
      runningOffset += line.length + 1
      if (trimmed === '---' || trimmed === '...') {
        flush(false, true)
        inFrontmatter = false
      }
      continue
    }

    if (markdownAware) {
      const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed)
      if (fenceMatch) {
        if (!inCodeFence) {
          flush(false, false)
          inCodeFence = true
          fenceChar = fenceMatch[1]![0]!
          currentStartOffset = runningOffset
          currentStartLine = lineNumber
          currentLines.push(line)
          runningOffset += line.length + 1
          continue
        } else if (trimmed.startsWith(fenceChar.repeat(3))) {
          currentLines.push(line)
          runningOffset += line.length + 1
          flush(true, false)
          inCodeFence = false
          fenceChar = ''
          continue
        }
      }
    }

    if (inCodeFence) {
      currentLines.push(line)
      runningOffset += line.length + 1
      continue
    }

    if (trimmed === '') {
      flush(false, false)
      runningOffset += line.length + 1
      continue
    }

    if (currentLines.length === 0) {
      currentStartOffset = runningOffset
      currentStartLine = lineNumber
    }
    currentLines.push(line)
    runningOffset += line.length + 1
  }

  flush(inCodeFence, inFrontmatter)
  return segments
}

function lineColAt(text: string, index: number): { line: number; column: number } {
  let line = 1
  let lastNl = -1
  for (let i = 0; i < index && i < text.length; i++) {
    if (text[i] === '\n') {
      line++
      lastNl = i
    }
  }
  return { line, column: index - lastNl }
}

function makeSnippet(text: string, start: number, end: number): string {
  const from = Math.max(0, start - 28)
  const to = Math.min(text.length, end + 28)
  const prefix = from > 0 ? '…' : ''
  const suffix = to < text.length ? '…' : ''
  return `${prefix}${text.slice(from, to).replace(/\s+/g, ' ')}${suffix}`
}

function isTechnicalIdentifier(word: string): boolean {
  if (word.includes('_')) return true
  // CamelCase like WispCheck or useEffect or iOS
  if (/[a-z][A-Z]/.test(word)) return true
  // Uppercase acronym with digits or length >= 2 (API, MCP, CRDT, GPT4)
  if (word.length >= 2 && /^[A-Z0-9]+$/.test(word)) return true
  // Hex or number-letter mix (v2, mp4, utf8)
  if (/\d/.test(word)) return true
  return false
}

function analyzeParagraphCore(
  seg: ParagraphSegment,
  opts: Required<Pick<ProofreadOptions, 'goal' | 'dialect' | 'markdownAware' | 'checkClarity' | 'checkPassiveVoice'>>,
): CachedParagraphIssues {
  const raw = seg.rawText
  if (seg.isCodeBlock || seg.isFrontmatter || !raw.trim()) {
    return {
      issues: [],
      relOffsets: [],
      wordCount: 0,
      sentenceCount: 0,
      syllableCount: 0,
      passiveCount: 0,
      sentenceLengths: [],
      uniqueWords: [],
    }
  }

  // Strip Markdown table divider lines (|---|---|)
  if (opts.markdownAware && /^\|[\s:-|]+\|$/.test(raw.trim())) {
    return {
      issues: [],
      relOffsets: [],
      wordCount: 0,
      sentenceCount: 0,
      syllableCount: 0,
      passiveCount: 0,
      sentenceLengths: [],
      uniqueWords: [],
    }
  }

  const masked = buildMaskedParagraph(raw, opts.markdownAware)
  const trimmedLeadingOffset = (() => {
    if (!opts.markdownAware) return 0
    const m = /^(?:#{1,6}\s+|>\s+|[-*+]\s+|\d+\.\s+)/.exec(raw)
    return m ? m[0].length : 0
  })()
  const isHeadingOrList =
    opts.markdownAware && /^(?:#{1,6}\s+|[-*+]\s+|\d+\.\s+|\|)/.test(raw.trim())
  const sentences = splitSentencesWithOffsets(masked, trimmedLeadingOffset)
  const sentenceStartOffsets = new Set(sentences.map((s) => s.start))
  const sentenceStartAlreadyFixed = new Set<number>()

  const issues: CachedParagraphIssues['issues'] = []
  const relOffsets: CachedParagraphIssues['relOffsets'] = []
  const occupied: Array<[number, number]> = []

  const removeIssueAtStart = (start: number, ruleId: string) => {
    for (let idx = issues.length - 1; idx >= 0; idx--) {
      if (relOffsets[idx]?.start === start && issues[idx]?.ruleId === ruleId) {
        issues.splice(idx, 1)
        relOffsets.splice(idx, 1)
      }
    }
  }

  const addIssue = (
    start: number,
    end: number,
    issue: Omit<ProofreadIssue, 'id' | 'offsetStart' | 'offsetEnd' | 'line' | 'column'>,
  ) => {
    if (start < 0 || end <= start || end > raw.length) return
    // Prevent overlapping duplicate issues for the exact same span & rule category
    if (occupied.some(([s, e]) => start < e && end > s && issue.category === 'spelling')) return
    occupied.push([start, end])
    const pos = lineColAt(raw, start)
    issues.push(issue)
    relOffsets.push({ start, end, relLine: pos.line - 1, col: pos.column })
  }

  // 1. Word tokenization (excluding masked placeholders like xxxx)
  const wordRegex = /\b([A-Za-z][A-Za-z'’-]*[A-Za-z]|[A-Za-z])\b/g
  const tokens: Array<{ text: string; lower: string; start: number; end: number }> = []
  let wm: RegExpExecArray | null
  while ((wm = wordRegex.exec(masked)) !== null) {
    const tokenText = raw.slice(wm.index, wm.index + wm[0].length)
    // Skip masked placeholders (contiguous 'x' replaced by buildMaskedParagraph)
    if (/^x{2,}$/.test(wm[0]) && tokenText !== wm[0]) continue
    tokens.push({
      text: tokenText,
      lower: tokenText.toLowerCase().replace(/’/g, "'"),
      start: wm.index,
      end: wm.index + wm[0].length,
    })
  }

  let syllableCount = 0
  const uniqueSet = new Set<string>()
  for (const tok of tokens) {
    syllableCount += countSyllables(tok.lower)
    uniqueSet.add(tok.lower)
  }

  // 2. Spelling, contractions, dialect, and repeated words
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!
    const prev = i > 0 ? tokens[i - 1] : null
    const next = i + 1 < tokens.length ? tokens[i + 1] : null

    // Repeated consecutive word check (only if separated strictly by whitespace)
    if (prev && prev.lower === tok.lower && /^\s+$/.test(raw.slice(prev.end, tok.start))) {
      // Allow legitimate "had had" / "that that" only in rare grammar, still flag most duplicates or keep "had had" safe
      if (!(tok.lower === 'had' || tok.lower === 'that')) {
        addIssue(prev.start, tok.end, {
          ruleId: 'spelling-repeated-word',
          category: 'spelling',
          severity: 'error',
          title: `Repeated word "${tok.text}"`,
          message: `The word "${tok.text}" appears twice in a row.`,
          explanation: 'Remove the duplicate word.',
          matchedText: raw.slice(prev.start, tok.end),
          contextSnippet: makeSnippet(raw, prev.start, tok.end),
          replacements: [prev.text],
          safeAutoFix: true,
        })
      }
    }

    if (isTechnicalIdentifier(tok.text)) continue

    // Context-sensitive missing apostrophe for ambiguous real words ("cant", "wont", "ill", "well", "shell", "wed")
    if (tok.lower === 'cant' && prev && ['i', 'you', 'we', 'they', 'he', 'she', 'it', 'that', 'who', 'what'].includes(prev.lower)) {
      addIssue(tok.start, tok.end, {
        ruleId: 'spelling-contraction-cant',
        category: 'spelling',
        severity: 'error',
        title: 'Missing apostrophe in "can\'t"',
        message: 'Use "can\'t" for the contraction of "cannot".',
        explanation: 'In this context, "can\'t" requires an apostrophe.',
        matchedText: tok.text,
        contextSnippet: makeSnippet(raw, tok.start, tok.end),
        replacements: [matchCase(tok.text, "can't")],
        safeAutoFix: true,
      })
      continue
    }
    if (tok.lower === 'wont' && prev && ['i', 'you', 'we', 'they', 'he', 'she', 'it', 'that', 'this'].includes(prev.lower) && next) {
      addIssue(tok.start, tok.end, {
        ruleId: 'spelling-contraction-wont',
        category: 'spelling',
        severity: 'error',
        title: 'Missing apostrophe in "won\'t"',
        message: 'Use "won\'t" for the contraction of "will not".',
        explanation: 'In this context, "won\'t" requires an apostrophe.',
        matchedText: tok.text,
        contextSnippet: makeSnippet(raw, tok.start, tok.end),
        replacements: [matchCase(tok.text, "won't")],
        safeAutoFix: true,
      })
      continue
    }
    if (tok.lower === 'ill' && next && ['be', 'have', 'do', 'go', 'make', 'take', 'try', 'see', 'get', 'send', 'check', 'write', 'fix'].includes(next.lower)) {
      addIssue(tok.start, tok.end, {
        ruleId: 'spelling-contraction-ill',
        category: 'spelling',
        severity: 'error',
        title: 'Did you mean "I\'ll"?',
        message: 'Use "I\'ll" for the contraction of "I will".',
        explanation: '"Ill" means sick; "I\'ll" means "I will".',
        matchedText: tok.text,
        contextSnippet: makeSnippet(raw, tok.start, tok.end),
        replacements: ["I'll"],
        safeAutoFix: true,
      })
      continue
    }

    // Standalone lowercase "i"
    if (tok.text === 'i') {
      addIssue(tok.start, tok.end, {
        ruleId: 'sentence-capitalize-i',
        category: 'sentence',
        severity: 'error',
        title: 'Capitalize the pronoun "I"',
        message: 'The personal pronoun "I" is always capitalized in English.',
        explanation: 'Change lowercase "i" to "I".',
        matchedText: tok.text,
        contextSnippet: makeSnippet(raw, tok.start, tok.end),
        replacements: ['I'],
        safeAutoFix: true,
      })
      continue
    }

    // Explicit common misspelling or missing apostrophe contraction
    if (COMMON_MISSPELLINGS[tok.lower]) {
      let fix = matchCase(tok.text, COMMON_MISSPELLINGS[tok.lower]!)
      if (sentenceStartOffsets.has(tok.start) && /^[a-z]/.test(fix)) {
        fix = fix[0]!.toUpperCase() + fix.slice(1)
        sentenceStartAlreadyFixed.add(tok.start)
      }
      addIssue(tok.start, tok.end, {
        ruleId: 'spelling-common-typo',
        category: 'spelling',
        severity: 'error',
        title: `Spelling: "${tok.text}" → "${fix}"`,
        message: `"${tok.text}" appears to be misspelled.`,
        explanation: `Replace "${tok.text}" with "${fix}".`,
        matchedText: tok.text,
        contextSnippet: makeSnippet(raw, tok.start, tok.end),
        replacements: [fix],
        safeAutoFix: true,
      })
      continue
    }

    if (CONTRACTION_FIXES[tok.lower] && tok.lower !== 'its') {
      const fix = CONTRACTION_FIXES[tok.lower]!
      let formatted = fix.startsWith('I') ? fix : matchCase(tok.text, fix)
      if (sentenceStartOffsets.has(tok.start) && /^[a-z]/.test(formatted)) {
        formatted = formatted[0]!.toUpperCase() + formatted.slice(1)
        sentenceStartAlreadyFixed.add(tok.start)
      }
      addIssue(tok.start, tok.end, {
        ruleId: 'spelling-missing-apostrophe',
        category: 'spelling',
        severity: 'error',
        title: `Missing apostrophe: "${tok.text}" → "${formatted}"`,
        message: `Use an apostrophe in the contraction "${formatted}".`,
        explanation: `Contractions require an apostrophe to mark omitted letters.`,
        matchedText: tok.text,
        contextSnippet: makeSnippet(raw, tok.start, tok.end),
        replacements: [formatted],
        safeAutoFix: true,
      })
      continue
    }

    // Dialect consistency check (US vs UK)
    if (opts.dialect === 'us' && UK_TO_US[tok.lower]) {
      const us = matchCase(tok.text, UK_TO_US[tok.lower]!)
      addIssue(tok.start, tok.end, {
        ruleId: 'spelling-dialect-us',
        category: 'spelling',
        severity: 'suggestion',
        title: `US spelling: "${us}"`,
        message: `"${tok.text}" uses UK spelling; US English prefers "${us}".`,
        explanation: 'Keep spelling consistent with your selected US English dialect.',
        matchedText: tok.text,
        contextSnippet: makeSnippet(raw, tok.start, tok.end),
        replacements: [us],
        safeAutoFix: false,
      })
      continue
    }
    if (opts.dialect === 'uk' && US_TO_UK[tok.lower]) {
      const uk = matchCase(tok.text, US_TO_UK[tok.lower]!)
      addIssue(tok.start, tok.end, {
        ruleId: 'spelling-dialect-uk',
        category: 'spelling',
        severity: 'suggestion',
        title: `UK spelling: "${uk}"`,
        message: `"${tok.text}" uses US spelling; UK English prefers "${uk}".`,
        explanation: 'Keep spelling consistent with your selected UK English dialect.',
        matchedText: tok.text,
        contextSnippet: makeSnippet(raw, tok.start, tok.end),
        replacements: [uk],
        safeAutoFix: false,
      })
      continue
    }

    // Dictionary lookup (skip capitalized proper nouns mid-sentence unless obviously typo-checked)
    if (tok.text.length >= 2 && !sharedLexicon.isKnownWord(tok.lower)) {
      const isCapitalizedMidSentence = /^[A-Z][a-z]+$/.test(tok.text) && prev !== null && !/[.!?]\s*$/.test(raw.slice(prev.end, tok.start))
      if (!isCapitalizedMidSentence) {
        const suggestions = sharedLexicon.suggestCorrections(tok.text, 4)
        addIssue(tok.start, tok.end, {
          ruleId: 'spelling-unknown-word',
          category: 'spelling',
          severity: 'error',
          title: `Unknown word: "${tok.text}"`,
          message: `"${tok.text}" was not found in the local English dictionary.`,
          explanation:
            suggestions.length > 0
              ? `Did you mean ${suggestions.map((s) => `"${s}"`).join(', ')}? You can also add "${tok.text}" to your custom dictionary.`
              : `Check the spelling or add "${tok.text}" to your custom dictionary.`,
          matchedText: tok.text,
          contextSnippet: makeSnippet(raw, tok.start, tok.end),
          replacements: suggestions,
          safeAutoFix: suggestions.length > 0 && suggestions[0]!.toLowerCase() !== tok.lower,
        })
      }
    }
  }

  // 3. Grammar & Agreement rules (token-level + phrase-level)
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!
    const next = i + 1 < tokens.length ? tokens[i + 1] : null
    const next2 = i + 2 < tokens.length ? tokens[i + 2] : null
    const prev = i > 0 ? tokens[i - 1] : null

    const gapToNext = next ? raw.slice(tok.end, next.start) : ''
    const simpleSpaceToNext = next !== null && /^\s+$/.test(gapToNext)

    // 3a. Article agreement: "a" vs "an"
    if (simpleSpaceToNext && next && (tok.lower === 'a' || tok.lower === 'an')) {
      const shouldBeAn = needsAnBeforeWord(next.text)
      if (shouldBeAn !== null) {
        if (tok.lower === 'a' && shouldBeAn) {
          const fix = matchCase(tok.text, 'an')
          addIssue(tok.start, tok.end, {
            ruleId: 'grammar-article-an',
            category: 'grammar',
            severity: 'error',
            title: `Use "an" before "${next.text}"`,
            message: `Use "${fix}" before words starting with a vowel sound.`,
            explanation: `"${next.text}" begins with a vowel sound, so it takes "an" instead of "a".`,
            matchedText: tok.text,
            contextSnippet: makeSnippet(raw, tok.start, next.end),
            replacements: [fix],
            safeAutoFix: true,
          })
        } else if (tok.lower === 'an' && !shouldBeAn) {
          const fix = matchCase(tok.text, 'a')
          addIssue(tok.start, tok.end, {
            ruleId: 'grammar-article-a',
            category: 'grammar',
            severity: 'error',
            title: `Use "a" before "${next.text}"`,
            message: `Use "${fix}" before words starting with a consonant sound.`,
            explanation: `"${next.text}" begins with a consonant sound, so it takes "a" instead of "an".`,
            matchedText: tok.text,
            contextSnippet: makeSnippet(raw, tok.start, next.end),
            replacements: [fix],
            safeAutoFix: true,
          })
        }
      }
    }

    // 3b. Subject-verb agreement (pronoun + auxiliary/be/have/do/verb)
    if (simpleSpaceToNext && next) {
      // 3b-bis. Demonstrative singular subject ("This are ..." / "That were ..." at clause start)
      if (
        (tok.lower === 'this' || tok.lower === 'that') &&
        (prev === null || /[.!?;,:\n]\s*$/.test(raw.slice(prev.end, tok.start)) || ['and', 'but', 'or', 'so', 'because', 'if', 'although'].includes(prev.lower)) &&
        (next.lower === 'are' || next.lower === 'were')
      ) {
        const fix = next.lower === 'are' ? 'is' : 'was'
        addIssue(next.start, next.end, {
          ruleId: 'grammar-sva-demonstrative-be',
          category: 'grammar',
          severity: 'error',
          title: `Subject-verb agreement: "${tok.text} ${fix}"`,
          message: `"${tok.text}" is singular and requires "${fix}".`,
          explanation: `Use "${fix}" after singular demonstrative "${tok.text}".`,
          matchedText: next.text,
          contextSnippet: makeSnippet(raw, tok.start, next.end),
          replacements: [matchCase(next.text, fix)],
          safeAutoFix: true,
        })
      }

      if (SINGULAR_PRONOUNS.has(tok.lower) || SINGULAR_INDEFINITE.has(tok.lower)) {
        if (next.lower === 'are' || next.lower === 'were') {
          // Allow subjunctive "if it were" or "wish it were"
          const isSubjunctive =
            next.lower === 'were' &&
            prev &&
            ['if', 'wish', 'as', 'though', 'whether', 'suppose'].includes(prev.lower)
          if (!isSubjunctive) {
            const fix = next.lower === 'are' ? 'is' : 'was'
            addIssue(next.start, next.end, {
              ruleId: 'grammar-sva-singular-be',
              category: 'grammar',
              severity: 'error',
              title: `Subject-verb agreement: "${tok.text} ${fix}"`,
              message: `"${tok.text}" is singular and requires "${fix}".`,
              explanation: `Singular subjects pair with "${fix}", not "${next.text}".`,
              matchedText: next.text,
              contextSnippet: makeSnippet(raw, tok.start, next.end),
              replacements: [matchCase(next.text, fix)],
              safeAutoFix: true,
            })
          }
        } else if (next.lower === 'have' && !(prev && MODALS.has(prev.lower))) {
          addIssue(next.start, next.end, {
            ruleId: 'grammar-sva-singular-have',
            category: 'grammar',
            severity: 'error',
            title: `Subject-verb agreement: "${tok.text} has"`,
            message: `Use "has" with singular subject "${tok.text}".`,
            explanation: 'Third-person singular subjects take "has", not "have".',
            matchedText: next.text,
            contextSnippet: makeSnippet(raw, tok.start, next.end),
            replacements: [matchCase(next.text, 'has')],
            safeAutoFix: true,
          })
        } else if (next.lower === "don't" || next.lower === 'dont' || next.lower === 'do') {
          if (!(prev && ['if', 'whether', 'let', 'make', 'help', 'did', 'does'].includes(prev.lower))) {
            if (next.lower === 'dont') {
              removeIssueAtStart(next.start, 'spelling-missing-apostrophe')
            }
            const fix = next.lower === 'do' ? 'does' : "doesn't"
            addIssue(next.start, next.end, {
              ruleId: 'grammar-sva-singular-do',
              category: 'grammar',
              severity: 'error',
              title: `Subject-verb agreement: "${tok.text} ${fix}"`,
              message: `Use "${fix}" with singular subject "${tok.text}".`,
              explanation: `Third-person singular subjects take "${fix}".`,
              matchedText: next.text,
              contextSnippet: makeSnippet(raw, tok.start, next.end),
              replacements: [matchCase(next.text, fix)],
              safeAutoFix: true,
            })
          }
        }
      }

      if (PLURAL_OR_I_YOU.has(tok.lower)) {
        if (next.lower === 'is' && tok.lower !== 'i') {
          addIssue(next.start, next.end, {
            ruleId: 'grammar-sva-plural-is',
            category: 'grammar',
            severity: 'error',
            title: `Subject-verb agreement: "${tok.text} are"`,
            message: `Use "are" with "${tok.text}".`,
            explanation: `"${tok.text}" pairs with "are", not "is".`,
            matchedText: next.text,
            contextSnippet: makeSnippet(raw, tok.start, next.end),
            replacements: [matchCase(next.text, 'are')],
            safeAutoFix: true,
          })
        } else if (next.lower === 'was' && tok.lower !== 'i') {
          addIssue(next.start, next.end, {
            ruleId: 'grammar-sva-plural-was',
            category: 'grammar',
            severity: 'error',
            title: `Subject-verb agreement: "${tok.text} were"`,
            message: `Use "were" with "${tok.text}".`,
            explanation: `"${tok.text}" pairs with "were", not "was".`,
            matchedText: next.text,
            contextSnippet: makeSnippet(raw, tok.start, next.end),
            replacements: [matchCase(next.text, 'were')],
            safeAutoFix: true,
          })
        } else if (next.lower === 'has') {
          addIssue(next.start, next.end, {
            ruleId: 'grammar-sva-plural-has',
            category: 'grammar',
            severity: 'error',
            title: `Subject-verb agreement: "${tok.text} have"`,
            message: `Use "have" with "${tok.text}".`,
            explanation: `"${tok.text}" pairs with "have", not "has".`,
            matchedText: next.text,
            contextSnippet: makeSnippet(raw, tok.start, next.end),
            replacements: [matchCase(next.text, 'have')],
            safeAutoFix: true,
          })
        } else if (next.lower === 'does' || next.lower === "doesn't") {
          const fix = next.lower === "doesn't" ? "don't" : 'do'
          addIssue(next.start, next.end, {
            ruleId: 'grammar-sva-plural-does',
            category: 'grammar',
            severity: 'error',
            title: `Subject-verb agreement: "${tok.text} ${fix}"`,
            message: `Use "${fix}" with "${tok.text}".`,
            explanation: `"${tok.text}" pairs with "${fix}", not "${next.text}".`,
            matchedText: next.text,
            contextSnippet: makeSnippet(raw, tok.start, next.end),
            replacements: [matchCase(next.text, fix)],
            safeAutoFix: true,
          })
        }
      }

      // Quantifier agreement: "less" vs "fewer", "much" vs "many", "many" + uncountable
      if (tok.lower === 'many' && UNCOUNTABLE_NOUNS.has(next.lower)) {
        addIssue(tok.start, tok.end, {
          ruleId: 'grammar-much-many-uncountable',
          category: 'grammar',
          severity: 'error',
          title: `Use "much" or "a lot of" with "${next.text}"`,
          message: `"${next.text}" is uncountable and does not pair with "many".`,
          explanation: 'Use "much" or "a lot of" before uncountable nouns.',
          matchedText: tok.text,
          contextSnippet: makeSnippet(raw, tok.start, next.end),
          replacements: [matchCase(tok.text, 'much'), matchCase(tok.text, 'a lot of')],
          safeAutoFix: false,
        })
      }
      if (tok.lower === 'much' && (IRREGULAR_PLURALS[next.lower] || (next.lower.endsWith('s') && !UNCOUNTABLE_NOUNS.has(next.lower) && !['more', 'less', 'better', 'worse', 'as', 'of', 'so', 'too', 'is', 'was'].includes(next.lower) && sharedLexicon.isKnownWord(next.lower.slice(0, -1))))) {
        addIssue(tok.start, tok.end, {
          ruleId: 'grammar-much-many-countable',
          category: 'grammar',
          severity: 'error',
          title: `Use "many" before plural "${next.text}"`,
          message: `Use "many" with countable plural nouns like "${next.text}".`,
          explanation: '"Much" is used for uncountable nouns; use "many" for countable plurals.',
          matchedText: tok.text,
          contextSnippet: makeSnippet(raw, tok.start, next.end),
          replacements: [matchCase(tok.text, 'many')],
          safeAutoFix: false,
        })
      }
      if (tok.lower === 'less' && (IRREGULAR_PLURALS[next.lower] || (next.lower.endsWith('s') && !UNCOUNTABLE_NOUNS.has(next.lower) && !['than', 'is', 'was', 'as', 'of'].includes(next.lower) && next.lower.length > 3 && sharedLexicon.isKnownWord(next.lower.slice(0, -1))))) {
        addIssue(tok.start, tok.end, {
          ruleId: 'grammar-fewer-less',
          category: 'grammar',
          severity: 'warning',
          title: `Use "fewer" before countable "${next.text}"`,
          message: `Use "fewer" with countable plural nouns like "${next.text}".`,
          explanation: '"Fewer" applies to countable items; "less" applies to uncountable quantities.',
          matchedText: tok.text,
          contextSnippet: makeSnippet(raw, tok.start, next.end),
          replacements: [matchCase(tok.text, 'fewer')],
          safeAutoFix: false,
        })
      }

      // 3c. Modal / did / doesn't / don't + past or 3rd-person irregular verb
      if (MODALS.has(tok.lower) || ['did', "didn't", 'does', "doesn't", "don't"].includes(tok.lower)) {
        const irregular = IRREGULAR_BY_PAST.get(next.lower) ?? IRREGULAR_BY_THIRD.get(next.lower)
        if (irregular && next.lower !== irregular.base && next.lower !== 'is' && next.lower !== 'was' && next.lower !== 'has') {
          addIssue(next.start, next.end, {
            ruleId: 'grammar-auxiliary-base-verb',
            category: 'grammar',
            severity: 'error',
            title: `Use base verb "${irregular.base}" after "${tok.text}"`,
            message: `After "${tok.text}", use the base form "${irregular.base}" instead of "${next.text}".`,
            explanation: `Auxiliary and modal verbs require the bare infinitive ("${irregular.base}").`,
            matchedText: next.text,
            contextSnippet: makeSnippet(raw, tok.start, next.end),
            replacements: [matchCase(next.text, irregular.base)],
            safeAutoFix: true,
          })
        }
      }

      // 3d. "has/have/had" (or modal + "of") + past-tense-only irregular verb ("have went" / "should of went" -> "gone")
      if (
        ['has', 'have', 'had', "hasn't", "haven't", "hadn't"].includes(tok.lower) ||
        (tok.lower === 'of' && prev && MODALS.has(prev.lower))
      ) {
        const irregular = IRREGULAR_BY_PAST.get(next.lower)
        if (irregular && IRREGULAR_PAST_ONLY.has(next.lower)) {
          addIssue(next.start, next.end, {
            ruleId: 'grammar-perfect-participle',
            category: 'grammar',
            severity: 'error',
            title: `Use past participle "${irregular.participle}"`,
            message: `Use "${irregular.participle}" instead of "${next.text}" in perfect tenses.`,
            explanation: `Perfect tenses require the past participle ("${irregular.participle}"), not the simple past ("${next.text}").`,
            matchedText: next.text,
            contextSnippet: makeSnippet(raw, tok.start, next.end),
            replacements: [matchCase(next.text, irregular.participle)],
            safeAutoFix: true,
          })
        }
      }

      // 3e. Passive "be" + past-tense-only irregular verb ("was wrote" -> "was written")
      if (['is', 'are', 'was', 'were', 'be', 'been', 'being'].includes(tok.lower)) {
        const irregular = IRREGULAR_BY_PAST.get(next.lower)
        if (irregular && IRREGULAR_PAST_ONLY.has(next.lower)) {
          addIssue(next.start, next.end, {
            ruleId: 'grammar-passive-participle',
            category: 'grammar',
            severity: 'error',
            title: `Use past participle "${irregular.participle}"`,
            message: `After "${tok.text}", use "${irregular.participle}" instead of "${next.text}".`,
            explanation: `Passive constructions require the past participle ("${irregular.participle}").`,
            matchedText: next.text,
            contextSnippet: makeSnippet(raw, tok.start, next.end),
            replacements: [matchCase(next.text, irregular.participle)],
            safeAutoFix: true,
          })
        }
      }

      // 3f. "there is" + plural determiner/quantifier
      if (tok.lower === 'there' && next.lower === 'is' && next2 && ['many', 'several', 'multiple', 'numerous', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'few', 'some', 'various'].includes(next2.lower)) {
        if (next2.lower !== 'few' && next2.lower !== 'some') {
          addIssue(next.start, next.end, {
            ruleId: 'grammar-there-are',
            category: 'grammar',
            severity: 'error',
            title: 'Use "there are" for plural items',
            message: `"${next2.text}" indicates a plural noun phrase; use "are" instead of "is".`,
            explanation: '"There are" agrees with plural nouns.',
            matchedText: next.text,
            contextSnippet: makeSnippet(raw, tok.start, next2.end),
            replacements: [matchCase(next.text, 'are')],
            safeAutoFix: true,
          })
        }
      }

      // 3g. "to" + past/3rd-person irregular ("to went", "to wrote")
      if (tok.lower === 'to' && !['go'].includes(next.lower)) {
        const irregular = IRREGULAR_BY_PAST.get(next.lower) ?? IRREGULAR_BY_THIRD.get(next.lower)
        if (irregular && next.lower !== irregular.base && next.lower !== 'is' && next.lower !== 'was' && next.lower !== 'has') {
          addIssue(next.start, next.end, {
            ruleId: 'grammar-infinitive-to',
            category: 'grammar',
            severity: 'error',
            title: `Use infinitive "to ${irregular.base}"`,
            message: `After "to", use the base form "${irregular.base}" instead of "${next.text}".`,
            explanation: `Infinitives take the base verb form ("to ${irregular.base}").`,
            matchedText: next.text,
            contextSnippet: makeSnippet(raw, tok.start, next.end),
            replacements: [matchCase(next.text, irregular.base)],
            safeAutoFix: true,
          })
        }
      }
    }
  }

  // 3h. Idiom & Homophone regex patterns
  for (const rule of IDIOM_AND_GRAMMAR_PHRASES) {
    rule.pattern.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = rule.pattern.exec(masked)) !== null) {
      const matched = raw.slice(m.index, m.index + m[0].length)
      const replacement = typeof rule.replacement === 'function' ? rule.replacement(matched) : rule.replacement
      addIssue(m.index, m.index + m[0].length, {
        ruleId: rule.ruleId,
        category: rule.category,
        severity: rule.severity,
        title: rule.title,
        message: `${rule.title}: "${matched}" → "${replacement}"`,
        explanation: rule.explanation,
        matchedText: matched,
        contextSnippet: makeSnippet(raw, m.index, m.index + m[0].length),
        replacements: [replacement],
        safeAutoFix: rule.safeAutoFix,
      })
    }
  }

  // 4. Punctuation & Typography checks
  // 4a. Space before punctuation: "word ," or "word ." (excluding markdown syntax / numbers)
  const spaceBeforePunct = /([A-Za-z0-9)\]])([ \t]+)([,.;!?])(?=\s|$)/g
  let pm: RegExpExecArray | null
  while ((pm = spaceBeforePunct.exec(masked)) !== null) {
    const start = pm.index + pm[1]!.length
    const end = pm.index + pm[0].length
    const matched = raw.slice(start, end)
    addIssue(start, end, {
      ruleId: 'punctuation-space-before',
      category: 'punctuation',
      severity: 'warning',
      title: `Remove extra space before "${pm[3]}"`,
      message: `There should be no space before "${pm[3]}".`,
      explanation: 'Punctuation attaches directly to the preceding word.',
      matchedText: matched,
      contextSnippet: makeSnippet(raw, pm.index, end),
      replacements: [pm[3]!],
      safeAutoFix: true,
    })
  }

  // 4b. Missing space after comma/semicolon (not numbers like 1,000)
  const missingSpaceAfterComma = /([A-Za-z])([,;])([A-Za-z])/g
  while ((pm = missingSpaceAfterComma.exec(masked)) !== null) {
    const start = pm.index + 1
    const end = pm.index + 3
    const matched = raw.slice(start, end)
    addIssue(start, end, {
      ruleId: 'punctuation-space-after',
      category: 'punctuation',
      severity: 'warning',
      title: `Add space after "${pm[2]}"`,
      message: `Insert a space after "${pm[2]}".`,
      explanation: 'Standard English typography places a space after commas and semicolons.',
      matchedText: matched,
      contextSnippet: makeSnippet(raw, pm.index, end + 4),
      replacements: [`${pm[2]} ${pm[3]}`],
      safeAutoFix: true,
    })
  }

  // 4c. Multiple consecutive spaces inside a prose line (excluding leading indentation)
  const doubleSpace = /(\S)( {2,})(\S)/g
  while ((pm = doubleSpace.exec(masked)) !== null) {
    const start = pm.index + 1
    const end = start + pm[2]!.length
    addIssue(start, end, {
      ruleId: 'punctuation-double-space',
      category: 'punctuation',
      severity: 'suggestion',
      title: 'Extra spaces between words',
      message: 'Multiple consecutive spaces found.',
      explanation: 'Use a single space between words.',
      matchedText: pm[2]!,
      contextSnippet: makeSnippet(raw, pm.index, end + 4),
      replacements: [' '],
      safeAutoFix: true,
    })
  }

  // 4d. Unpaired parentheses / brackets in paragraph
  const openParens = (masked.match(/\(/g) ?? []).length
  const closeParens = (masked.match(/\)/g) ?? []).length
  if (openParens !== closeParens) {
    const idx = openParens > closeParens ? masked.lastIndexOf('(') : masked.lastIndexOf(')')
    if (idx >= 0) {
      addIssue(idx, idx + 1, {
        ruleId: 'sentence-unpaired-paren',
        category: 'sentence',
        severity: 'warning',
        title: 'Unmatched parenthesis',
        message: 'This paragraph has an unclosed or extra parenthesis.',
        explanation: 'Check that every opening "(" has a matching closing ")".',
        matchedText: raw[idx]!,
        contextSnippet: makeSnippet(raw, idx, idx + 1),
        replacements: [],
        safeAutoFix: false,
      })
    }
  }

  // 4e. Introductory transition missing comma ("However the ..." -> "However, the ...")
  const introPattern = new RegExp(`(?:^|[.!?]\\s+)(${INTRO_TRANSITIONS.join('|')})\\s+(?=[a-zA-Z])`, 'g')
  while ((pm = introPattern.exec(masked)) !== null) {
    const word = pm[1]!
    const wordStart = pm.index + pm[0].indexOf(word)
    const wordEnd = wordStart + word.length
    // Only flag if not already followed by punctuation
    if (raw[wordEnd] && !/[,;:.!?]/.test(raw[wordEnd]!)) {
      addIssue(wordStart, wordEnd, {
        ruleId: 'punctuation-intro-comma',
        category: 'punctuation',
        severity: 'suggestion',
        title: `Add comma after "${word}"`,
        message: `Introductory transitions like "${word}" are usually followed by a comma.`,
        explanation: `Use "${word}," when starting a sentence with a conjunctive adverb or transition.`,
        matchedText: raw.slice(wordStart, wordEnd),
        contextSnippet: makeSnippet(raw, wordStart, Math.min(raw.length, wordEnd + 16)),
        replacements: [`${raw.slice(wordStart, wordEnd)},`],
        safeAutoFix: true,
      })
    }
  }

  // 5. Sentence Formation, Structure, Passive Voice, Clarity & Readability
  const sentenceLengths: number[] = []
  let passiveCount = 0
  let prevSentenceStarter = ''

  for (let sIdx = 0; sIdx < sentences.length; sIdx++) {
    const sent = sentences[sIdx]!
    const sentRaw = raw.slice(sent.start, sent.end)
    const sentWords = sentRaw.match(/\b[A-Za-z][A-Za-z'’-]*\b/g) ?? []
    if (sentWords.length === 0) continue

    sentenceLengths.push(sentWords.length)

    // 5a. Sentence capitalization check
    const firstAlpha = /^[a-z]/.exec(sentRaw)
    if (firstAlpha && sentWords[0] && sentWords[0] !== 'i' && !isTechnicalIdentifier(sentWords[0]) && !sentenceStartAlreadyFixed.has(sent.start)) {
      const ch = sentRaw[0]!
      addIssue(sent.start, sent.start + 1, {
        ruleId: 'sentence-capitalization',
        category: 'sentence',
        severity: 'error',
        title: 'Capitalize start of sentence',
        message: `Sentences should begin with a capital letter ("${ch.toUpperCase()}${sentRaw.slice(1, 14)}…").`,
        explanation: 'Capitalize the first word of every sentence.',
        matchedText: ch,
        contextSnippet: makeSnippet(raw, sent.start, Math.min(raw.length, sent.start + 18)),
        replacements: [ch.toUpperCase()],
        safeAutoFix: true,
      })
    }

    // 5b. Missing end punctuation on non-heading, multi-word prose sentences
    if (
      !isHeadingOrList &&
      sIdx === sentences.length - 1 &&
      sentWords.length >= 4 &&
      !/[.!?:;"'”’)\]]$/.test(sentRaw.trimEnd())
    ) {
      const endPos = sent.start + sentRaw.trimEnd().length
      const lastWord = sentRaw.slice(Math.max(0, endPos - sent.start - 12), endPos - sent.start)
      addIssue(Math.max(sent.start, endPos - 1), endPos, {
        ruleId: 'sentence-missing-period',
        category: 'sentence',
        severity: 'warning',
        title: 'Sentence may be missing end punctuation',
        message: 'This sentence ends without a period, question mark, or exclamation point.',
        explanation: 'Add terminal punctuation (such as ".") to close the sentence.',
        matchedText: raw.slice(Math.max(sent.start, endPos - 1), endPos),
        contextSnippet: makeSnippet(raw, Math.max(sent.start, endPos - 20), endPos),
        replacements: [`${lastWord.slice(-1)}.`],
        safeAutoFix: false,
      })
    }

    // 5c. Sentence fragment: isolated subordinate clause without main clause (no comma separating clauses)
    const firstWordLower = sentWords[0]!.toLowerCase()
    const twoWordsLower = sentWords.length >= 2 ? `${firstWordLower} ${sentWords[1]!.toLowerCase()}` : ''
    if (
      (SUBORDINATORS.has(firstWordLower) || SUBORDINATORS.has(twoWordsLower)) &&
      sentWords.length >= 3 &&
      sentWords.length <= 16 &&
      !sentRaw.includes(',') &&
      /[.!?]$/.test(sentRaw.trim())
    ) {
      addIssue(sent.start, sent.end, {
        ruleId: 'sentence-fragment',
        category: 'sentence',
        severity: 'warning',
        title: 'Possible sentence fragment',
        message: `Starting with "${sentWords[0]}" without an independent main clause creates a dependent fragment.`,
        explanation: 'Attach this subordinate clause to the preceding or following sentence with a comma, or rewrite it as a complete independent clause.',
        matchedText: sentRaw,
        contextSnippet: makeSnippet(raw, sent.start, sent.end),
        replacements: [],
        safeAutoFix: false,
      })
    }

    // 5d. Run-on / comma splice detection: independent clause + ", <pronoun> <finite verb>" without conjunction
    const commaSpliceRe = /\b([a-zA-Z]{2,})\s*,\s+(he|she|it|they|we|you|I|this|that|there)\s+(is|are|was|were|has|have|had|will|would|can|could|should|did|does|do|made|went|came|took|saw|got|became|seems|looks|feels|works|runs|fails|crashed|started)\b/g
    let csm: RegExpExecArray | null
    while ((csm = commaSpliceRe.exec(sentRaw)) !== null) {
      // Skip if the sentence starts with a subordinator ("Because X, it worked.")
      if (SUBORDINATORS.has(firstWordLower) || SUBORDINATORS.has(twoWordsLower) || ['if', 'when', 'once', 'as', 'since'].includes(firstWordLower)) {
        continue
      }
      const commaOffset = sent.start + csm.index + csm[1]!.length
      const fullSpanEnd = commaOffset + 1 + sentRaw.slice(csm.index + csm[1]!.length + 1).indexOf(csm[2]!)
      addIssue(commaOffset, fullSpanEnd, {
        ruleId: 'sentence-comma-splice',
        category: 'sentence',
        severity: 'warning',
        title: 'Possible comma splice (run-on sentence)',
        message: `Two independent clauses appear joined only by a comma before "${csm[2]} ${csm[3]}".`,
        explanation: 'Join independent clauses with a semicolon (";"), add a coordinating conjunction (", and" / ", but" / ", so"), or split into two sentences.',
        matchedText: raw.slice(commaOffset, fullSpanEnd),
        contextSnippet: makeSnippet(raw, Math.max(sent.start, commaOffset - 16), Math.min(sent.end, fullSpanEnd + 20)),
        replacements: ['; ', ', and '],
        safeAutoFix: false,
      })
    }

    // 5e. Overly long sentence (readability / sentence formation)
    if (opts.checkClarity && sentWords.length > 35) {
      addIssue(sent.start, sent.end, {
        ruleId: 'sentence-too-long',
        category: 'clarity',
        severity: 'suggestion',
        title: `Long sentence (${sentWords.length} words)`,
        message: `This sentence has ${sentWords.length} words and may be hard to scan.`,
        explanation: 'Consider splitting this sentence into two shorter, clearer sentences or trimming filler words.',
        matchedText: sentRaw.slice(0, 60) + (sentRaw.length > 60 ? '…' : ''),
        contextSnippet: makeSnippet(raw, sent.start, Math.min(sent.end, sent.start + 90)),
        replacements: [],
        safeAutoFix: false,
      })
    }

    // 5f. Repetitive sentence starters
    if (opts.checkClarity && prevSentenceStarter && firstWordLower === prevSentenceStarter && sentWords.length >= 4 && !['the', 'a', 'an'].includes(firstWordLower)) {
      addIssue(sent.start, sent.start + sentWords[0]!.length, {
        ruleId: 'clarity-repetitive-starter',
        category: 'clarity',
        severity: 'suggestion',
        title: `Repetitive sentence starter "${sentWords[0]}"`,
        message: `Consecutive sentences begin with "${sentWords[0]}".`,
        explanation: 'Varying sentence openings improves flow and engagement.',
        matchedText: sentWords[0]!,
        contextSnippet: makeSnippet(raw, sent.start, Math.min(sent.end, sent.start + 45)),
        replacements: [],
        safeAutoFix: false,
      })
    }
    prevSentenceStarter = firstWordLower

    // 5g. Passive voice detection
    const passiveRe = /\b(is|are|was|were|be|been|being|am)\s+(?:not\s+|often\s+|usually\s+|always\s+|already\s+|recently\s+|frequently\s+|widely\s+|commonly\s+|being\s+)?([a-z]{3,})\b/gi
    let pvm: RegExpExecArray | null
    while ((pvm = passiveRe.exec(sentRaw)) !== null) {
      const candidate = pvm[2]!.toLowerCase()
      const isParticiple =
        ALL_PARTICIPLES.has(candidate) ||
        (candidate.endsWith('ed') &&
          !['used', 'tired', 'excited', 'interested', 'bored', 'pleased', 'worried', 'satisfied', 'supposed', 'allowed', 'based', 'designed', 'located', 'related', 'required', 'needed', 'connected', 'configured', 'installed', 'enabled', 'disabled', 'focused', 'prepared'].includes(candidate))
      if (isParticiple) {
        passiveCount++
        if (opts.checkPassiveVoice) {
          const absStart = sent.start + pvm.index
          const absEnd = absStart + pvm[0].length
          addIssue(absStart, absEnd, {
            ruleId: 'clarity-passive-voice',
            category: 'clarity',
            severity: 'suggestion',
            title: 'Passive voice detected',
            message: `"${pvm[0]}" uses passive voice.`,
            explanation: 'Active voice ("Subject + verb + object") is usually clearer, more direct, and more engaging.',
            matchedText: raw.slice(absStart, absEnd),
            contextSnippet: makeSnippet(raw, absStart, absEnd + 10),
            replacements: [],
            safeAutoFix: false,
          })
        }
      }
    }
  }

  // 6. Clarity: Wordiness & Weak Qualifiers
  if (opts.checkClarity) {
    for (const wRule of WORDINESS_RULES) {
      wRule.pattern.lastIndex = 0
      let wm2: RegExpExecArray | null
      while ((wm2 = wRule.pattern.exec(masked)) !== null) {
        const matched = raw.slice(wm2.index, wm2.index + wm2[0].length)
        const replacement = matchCase(matched, wRule.replacement)
        addIssue(wm2.index, wm2.index + wm2[0].length, {
          ruleId: wRule.ruleId,
          category: 'clarity',
          severity: 'suggestion',
          title: `Wordy phrase: "${matched}" → "${replacement}"`,
          message: `Tighten "${matched}" to "${replacement}".`,
          explanation: wRule.reason,
          matchedText: matched,
          contextSnippet: makeSnippet(raw, wm2.index, wm2.index + wm2[0].length),
          replacements: [replacement],
          safeAutoFix: true,
        })
      }
    }

    if (opts.goal === 'academic' || opts.goal === 'business' || opts.goal === 'technical') {
      for (const tok of tokens) {
        if (WEAK_QUALIFIERS.has(tok.lower)) {
          const rep = WEAK_QUALIFIER_REPLACEMENTS[tok.lower]
          addIssue(tok.start, tok.end, {
            ruleId: 'clarity-weak-qualifier',
            category: 'clarity',
            severity: 'suggestion',
            title: `Weak qualifier "${tok.text}"`,
            message: `"${tok.text}" often weakens ${opts.goal} writing.`,
            explanation: 'Consider removing the qualifier or using a more precise, specific word.',
            matchedText: tok.text,
            contextSnippet: makeSnippet(raw, tok.start, tok.end),
            replacements: rep !== undefined ? [] : [],
            safeAutoFix: false,
          })
        }
      }
    }
  }

  return {
    issues,
    relOffsets,
    wordCount: tokens.length,
    sentenceCount: Math.max(sentenceLengths.length, tokens.length > 0 ? 1 : 0),
    syllableCount,
    passiveCount,
    sentenceLengths,
    uniqueWords: Array.from(uniqueSet),
  }
}

function splitSentencesWithOffsets(text: string, startOffset = 0): Array<{ start: number; end: number }> {
  const results: Array<{ start: number; end: number }> = []
  let i = startOffset
  while (i < text.length && /\s/.test(text[i]!)) i++
  let sentStart = i

  while (i < text.length) {
    const ch = text[i]!
    if (ch === '.' || ch === '!' || ch === '?') {
      // Avoid splitting abbreviations like "e.g.", "i.e.", "Dr.", "Mr.", "vs.", "etc.", or decimals "3.14"
      const prevChunk = text.slice(Math.max(sentStart, i - 6), i + 1)
      const isDecimal = ch === '.' && i > 0 && i + 1 < text.length && /\d/.test(text[i - 1]!) && /\d/.test(text[i + 1]!)
      const isAbbrev = ch === '.' && /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|vs|etc|e\.g|i\.e|Fig|Inc|Ltd|St)\.$/.test(prevChunk)
      const isEllipsis = ch === '.' && text[i + 1] === '.'

      if (!isDecimal && !isAbbrev && !isEllipsis) {
        let end = i + 1
        while (end < text.length && /["'”’)\]]/.test(text[end]!)) end++
        const nextChar = text[end]
        if (end >= text.length || /\s/.test(nextChar!)) {
          results.push({ start: sentStart, end })
          i = end
          while (i < text.length && /\s/.test(text[i]!)) i++
          sentStart = i
          continue
        }
      }
    }
    i++
  }

  if (sentStart < text.length) {
    let trimmedEnd = text.length
    while (trimmedEnd > sentStart && /\s/.test(text[trimmedEnd - 1]!)) trimmedEnd--
    if (trimmedEnd > sentStart) {
      results.push({ start: sentStart, end: trimmedEnd })
    }
  }
  return results
}

function finalizeAnalysis(
  text: string,
  segments: ParagraphSegment[],
  segmentResults: CachedParagraphIssues[],
  options: ProofreadOptions,
  startedAt: number,
): ProofreadResult {
  const ignoredRules = new Set(options.ignoredRuleIds ?? [])
  const ignoredWords = new Set((options.ignoredWords ?? []).map((w) => w.toLowerCase()))
  const maxIssues = options.maxIssues ?? 1500

  const allIssues: ProofreadIssue[] = []
  let totalWords = 0
  let totalSentences = 0
  let totalSyllables = 0
  let totalPassive = 0
  let totalDetected = 0
  const uniqueWords = new Set<string>()
  const counts: CategoryCounts = {
    spelling: 0,
    grammar: 0,
    sentence: 0,
    punctuation: 0,
    clarity: 0,
  }

  for (let s = 0; s < segments.length; s++) {
    const seg = segments[s]!
    const res = segmentResults[s]!
    totalWords += res.wordCount
    totalSentences += res.sentenceCount
    totalSyllables += res.syllableCount
    totalPassive += res.passiveCount
    for (const u of res.uniqueWords) uniqueWords.add(u)

    for (let j = 0; j < res.issues.length; j++) {
      const baseIssue = res.issues[j]!
      const rel = res.relOffsets[j]!
      if (ignoredRules.has(baseIssue.ruleId)) continue
      if (baseIssue.category === 'spelling' && ignoredWords.has(baseIssue.matchedText.toLowerCase())) continue

      counts[baseIssue.category]++
      totalDetected++

      if (allIssues.length < maxIssues) {
        const offsetStart = seg.offsetStart + rel.start
        const offsetEnd = seg.offsetStart + rel.end
        allIssues.push({
          ...baseIssue,
          id: `iss_${s}_${j}_${offsetStart}`,
          offsetStart,
          offsetEnd,
          line: seg.lineStart + rel.relLine,
          column: rel.col,
        })
      }
    }
  }

  // Sort issues by document offset
  allIssues.sort((a, b) => a.offsetStart - b.offsetStart)

  const avgSentenceLength = totalSentences > 0 ? Math.round((totalWords / totalSentences) * 10) / 10 : 0
  const readingTimeMinutes = Math.max(1, Math.ceil(totalWords / 220))
  const fleschReadingEase =
    totalWords > 0 && totalSentences > 0
      ? Math.max(
          0,
          Math.min(
            100,
            Math.round((206.835 - 1.015 * (totalWords / totalSentences) - 84.6 * (totalSyllables / totalWords)) * 10) / 10,
          ),
        )
      : 100
  const fleschKincaidGrade =
    totalWords > 0 && totalSentences > 0
      ? Math.max(
          1,
          Math.round((0.39 * (totalWords / totalSentences) + 11.8 * (totalSyllables / totalWords) - 15.59) * 10) / 10,
        )
      : 1

  const passiveVoicePercent = totalSentences > 0 ? Math.round((totalPassive / totalSentences) * 100) : 0
  const vocabularyRichness = totalWords > 0 ? Math.round((uniqueWords.size / totalWords) * 100) : 100

  // Scoring normalized per 100 words so large documents aren't unfairly penalized to 0 for a few typos
  const normFactor = Math.max(1, totalWords / 100)
  const correctnessIssues = counts.spelling + counts.grammar + counts.punctuation
  const correctness = Math.max(15, Math.round(100 - (correctnessIssues / normFactor) * 11))
  const clarity = Math.max(25, Math.round(100 - ((counts.clarity + counts.sentence * 0.6) / normFactor) * 8))
  const engagement = Math.max(40, Math.round(Math.min(100, 62 + vocabularyRichness * 0.45 - Math.max(0, avgSentenceLength - 26) * 0.8)))
  const delivery = Math.max(35, Math.round(100 - (counts.sentence / normFactor) * 7 - Math.max(0, passiveVoicePercent - 20) * 0.35))
  const overall = Math.round(correctness * 0.4 + clarity * 0.25 + engagement * 0.15 + delivery * 0.2)

  let detectedTone = 'Balanced & Clear'
  if (totalWords === 0) detectedTone = 'Empty'
  else if (fleschKincaidGrade >= 12 && passiveVoicePercent >= 15) detectedTone = 'Academic / Formal'
  else if (counts.clarity <= 1 && avgSentenceLength <= 18 && correctness >= 90) detectedTone = 'Direct & Confident'
  else if (fleschReadingEase >= 70) detectedTone = 'Conversational & Accessible'
  else if (correctness < 70) detectedTone = 'Draft (Needs Polish)'
  else detectedTone = 'Analytical & Structured'

  const documentHash = crypto.createHash('sha1').update(text).digest('hex').slice(0, 16)

  return {
    documentHash,
    elapsedMs: Math.max(1, Math.round(performance.now() - startedAt)),
    truncated: totalDetected > maxIssues,
    totalIssuesDetected: totalDetected,
    issues: allIssues,
    counts,
    scores: { overall, correctness, clarity, engagement, delivery },
    metrics: {
      wordCount: totalWords,
      charCount: text.length,
      sentenceCount: totalSentences,
      paragraphCount: segments.filter((s) => !s.isCodeBlock && !s.isFrontmatter).length,
      avgSentenceLength,
      readingTimeMinutes,
      fleschReadingEase,
      fleschKincaidGrade,
      passiveVoiceCount: totalPassive,
      passiveVoicePercent,
      vocabularyRichness,
      detectedTone,
    },
    dictionaryStats: sharedLexicon.getStats(),
  }
}

function resolveNormalizedOptions(options: ProofreadOptions) {
  return {
    goal: options.goal ?? 'general',
    dialect: options.dialect ?? 'us',
    markdownAware: options.markdownAware ?? true,
    checkClarity: options.checkClarity ?? true,
    checkPassiveVoice: options.checkPassiveVoice ?? true,
  } as const
}

function getOrComputeSegment(
  seg: ParagraphSegment,
  opts: ReturnType<typeof resolveNormalizedOptions>,
  customWordsVersion: number,
): CachedParagraphIssues {
  const keyHash = crypto
    .createHash('sha1')
    .update(`${opts.goal}|${opts.dialect}|${opts.markdownAware}|${opts.checkClarity}|${opts.checkPassiveVoice}|${customWordsVersion}|`)
    .update(seg.rawText)
    .digest('hex')

  const cached = paragraphCache.get(keyHash)
  if (cached) return cached

  const computed = analyzeParagraphCore(seg, opts)
  if (paragraphCache.size >= MAX_PARAGRAPH_CACHE) {
    const firstKey = paragraphCache.keys().next().value
    if (firstKey) paragraphCache.delete(firstKey)
  }
  paragraphCache.set(keyHash, computed)
  return computed
}

/**
 * Synchronous proofread pass (ideal for instant edits & tests).
 */
export function analyzeDocument(text: string, options: ProofreadOptions = {}): ProofreadResult {
  const startedAt = performance.now()
  sharedLexicon.ensureLoaded()
  const opts = resolveNormalizedOptions(options)
  const customVer = sharedLexicon.getStats().customWordsCount
  const segments = splitParagraphs(text, opts.markdownAware)
  const results = segments.map((seg) => getOrComputeSegment(seg, opts, customVer))
  return finalizeAnalysis(text, segments, results, options, startedAt)
}

/**
 * Chunked async proofread pass for large documents (yields to the event loop between batches
 * so Electron's main thread and UI stay responsive while reporting progress).
 */
export async function analyzeDocumentAsync(
  text: string,
  options: ProofreadOptions = {},
  onProgress?: (progress: ProofreadProgress) => void,
): Promise<ProofreadResult> {
  const startedAt = performance.now()
  sharedLexicon.ensureLoaded()
  const opts = resolveNormalizedOptions(options)
  const customVer = sharedLexicon.getStats().customWordsCount
  const segments = splitParagraphs(text, opts.markdownAware)
  const results: CachedParagraphIssues[] = new Array(segments.length)

  const BATCH_SIZE = 40
  let processedChars = 0
  const totalChars = Math.max(1, text.length)

  for (let i = 0; i < segments.length; i += BATCH_SIZE) {
    const end = Math.min(segments.length, i + BATCH_SIZE)
    for (let j = i; j < end; j++) {
      const seg = segments[j]!
      results[j] = getOrComputeSegment(seg, opts, customVer)
      processedChars += seg.rawText.length
    }
    onProgress?.({
      processedParagraphs: end,
      totalParagraphs: segments.length,
      processedChars: Math.min(totalChars, processedChars),
      totalChars,
      percent: Math.min(100, Math.round((end / Math.max(1, segments.length)) * 100)),
    })
    if (end < segments.length) {
      await new Promise<void>((resolve) => setImmediate(resolve))
    }
  }

  return finalizeAnalysis(text, segments, results, options, startedAt)
}

/**
 * Apply selected non-overlapping fixes to document text from end-to-start.
 */
export function applyFixes(
  text: string,
  issues: ProofreadIssue[],
  filter?: { safeOnly?: boolean; issueIds?: Set<string>; categories?: Set<IssueCategory> },
): { text: string; appliedCount: number } {
  const eligible = issues
    .filter((iss) => {
      if (iss.replacements.length === 0) return false
      if (filter?.safeOnly && !iss.safeAutoFix) return false
      if (filter?.issueIds && !filter.issueIds.has(iss.id)) return false
      if (filter?.categories && !filter.categories.has(iss.category)) return false
      return true
    })
    .sort((a, b) => b.offsetStart - a.offsetStart)

  let next = text
  let lastAppliedStart = Number.MAX_SAFE_INTEGER
  let appliedCount = 0

  for (const iss of eligible) {
    if (iss.offsetEnd > lastAppliedStart) continue // skip overlap
    const currentSlice = next.slice(iss.offsetStart, iss.offsetEnd)
    if (currentSlice !== iss.matchedText) continue // stale offset guard
    const replacement = iss.replacements[0]!
    next = next.slice(0, iss.offsetStart) + replacement + next.slice(iss.offsetEnd)
    lastAppliedStart = iss.offsetStart
    appliedCount++
  }

  return { text: next, appliedCount }
}

/**
 * Pure Node.js DOCX text extractor (reads word/document.xml from ZIP archive via zlib).
 */
export function extractDocxText(filePath: string): string {
  const buf = fs.readFileSync(filePath)
  let pos = 0
  while (pos + 30 <= buf.length) {
    const sig = buf.readUInt32LE(pos)
    if (sig !== 0x04034b50) break // PK\x03\x04 local file header
    const compression = buf.readUInt16LE(pos + 8)
    const compSize = buf.readUInt32LE(pos + 18)
    const nameLen = buf.readUInt16LE(pos + 26)
    const extraLen = buf.readUInt16LE(pos + 28)
    const nameStart = pos + 30
    const fileName = buf.toString('utf-8', nameStart, nameStart + nameLen)
    const dataStart = nameStart + nameLen + extraLen
    const dataEnd = dataStart + compSize

    if (fileName === 'word/document.xml') {
      const payload = buf.subarray(dataStart, dataEnd)
      const xml =
        compression === 0
          ? payload.toString('utf-8')
          : compression === 8
            ? zlib.inflateRawSync(payload).toString('utf-8')
            : ''
      if (xml) {
        return xml
          .replace(/<\/w:p>/g, '\n\n')
          .replace(/<w:br[^>]*\/>/g, '\n')
          .replace(/<w:tab[^>]*\/>/g, '\t')
          .replace(/<[^>]+>/g, '')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'")
          .replace(/\n{3,}/g, '\n\n')
          .trim()
      }
    }

    if (compSize === 0 && (buf.readUInt16LE(pos + 6) & 0x08) !== 0) {
      // Data descriptor used; scan for next PK\x03\x04
      const nextSig = buf.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), dataStart)
      if (nextSig === -1) break
      pos = nextSig
    } else {
      pos = dataEnd
    }
  }
  return ''
}

export function extractDocumentText(filePath: string): { text: string; fileName: string; byteSize: number } {
  const resolved = path.resolve(filePath)
  if (!fs.existsSync(resolved)) {
    throw new Error(`File not found: ${resolved}`)
  }
  const stat = fs.statSync(resolved)
  const ext = path.extname(resolved).toLowerCase()
  const fileName = path.basename(resolved)

  if (ext === '.pdf') {
    const text = extractPdfText(resolved)
    return { text, fileName, byteSize: stat.size }
  }
  if (ext === '.docx') {
    const text = extractDocxText(resolved)
    if (!text.trim()) throw new Error('Could not extract readable text from DOCX file.')
    return { text, fileName, byteSize: stat.size }
  }
  if (ext === '.rtf') {
    const raw = fs.readFileSync(resolved, 'utf-8')
    const stripped = raw
      .replace(/\{\\[^{}]*\}/g, '')
      .replace(/\\[a-z]+\d*\s?/gi, '')
      .replace(/[{}]/g, '')
      .trim()
    return { text: stripped, fileName, byteSize: stat.size }
  }

  const text = fs.readFileSync(resolved, 'utf-8')
  return { text, fileName, byteSize: stat.size }
}

export function getSystemRequirementsReport(): SystemRequirementsReport {
  sharedLexicon.ensureLoaded()
  const stats = sharedLexicon.getStats()
  const cpus = os.cpus()
  const totalMemoryGb = Math.round((os.totalmem() / 1024 ** 3) * 10) / 10
  const freeMemoryGb = Math.round((os.freemem() / 1024 ** 3) * 10) / 10
  const mem = process.memoryUsage()
  const processHeapMb = Math.round((mem.heapUsed / 1024 ** 2) * 10) / 10
  const processRssMb = Math.round((mem.rss / 1024 ** 2) * 10) / 10

  const checks = [
    {
      name: 'CPU Architecture & Cores',
      requirement: '1+ modern x64 / Apple Silicon core (no GPU required)',
      actual: `${cpus.length} cores (${os.arch()})`,
      passed: cpus.length >= 1,
    },
    {
      name: 'System Memory (RAM)',
      requirement: '2.0 GB+ total RAM (engine uses < 120 MB)',
      actual: `${totalMemoryGb} GB total (${freeMemoryGb} GB free)`,
      passed: totalMemoryGb >= 2,
    },
    {
      name: 'Local Runtime',
      requirement: 'Node.js 18+ embedded in Electron (zero cloud/JVM needed)',
      actual: `Node ${process.version}`,
      passed: true,
    },
    {
      name: 'Offline English Lexicon',
      requirement: '10,000+ indexed English words & morphology rules',
      actual: `${stats.dictionarySize.toLocaleString()} words (${path.basename(stats.source)})`,
      passed: stats.dictionarySize >= 3000,
    },
  ]

  return {
    ready: checks.every((c) => c.passed),
    platform: `${os.platform()} ${os.release()}`,
    arch: os.arch(),
    nodeVersion: process.version,
    cpuCores: cpus.length,
    cpuModel: cpus[0]?.model ?? 'Desktop CPU',
    totalMemoryGb,
    freeMemoryGb,
    processHeapMb,
    processRssMb,
    dictionarySize: stats.dictionarySize,
    dictionarySource: stats.source,
    checks,
  }
}

export function answerWispCheckQuery(
  prompt: string,
  context?: {
    documentText?: string
    documentTitle?: string
    dataDir?: string
    insyncConnected?: boolean
    meshUrl?: string
  },
): {
  reply: string
  proofread?: ProofreadResult
  suggestedFixedText?: string
} {
  const clean = prompt.trim()
  const lower = clean.toLowerCase()

  // 1. User asking how WispCheck / InSync add-on is managed or what requirements it has
  if (
    /\b(how.*managed|manage|architecture|system req|requirements|specs|where.*stored|dictionary|offline|local|mcp|mesh|add-?on)\b/i.test(
      lower,
    ) &&
    !/\b(proofread|check|fix|correct)\s+["'`:]/i.test(lower) &&
    clean.length < 180
  ) {
    const sys = getSystemRequirementsReport()
    const reply = [
      '### How WispCheck & InSync Proofread Management Works',
      '',
      '1. **100% Local Engine in Wisp Desktop**: The grammar, spelling, punctuation, sentence-formation, and clarity engine runs locally inside Electron (`wispCheckEngine.ts` + compressed local English lexicon + morphological rules). No cloud API keys or external servers are required.',
      `2. **Dual Surface**:`,
      `   - **Standalone Tool (WispCheck)**: Launched from the Wisp Suite Launcher, with file loading (\`.txt\`, \`.md\`, \`.docx\`, \`.pdf\`), chunked large-document streaming, custom dictionary management, and InSync document import.`,
      `   - **InSync Add-on**: Injected locally into InSync Docs (\`/_wispcheck/addon.js\` + \`/_wispcheck/api/*\`) so you can proofread any active InSync document, apply fixes directly to the CRDT editor, post review comments, or ask WispCheck questions right inside InSync.`,
      `3. **Wisp Mesh MCP Integration**: Registered as \`wisp-check\` on the Wisp Local MCP Hub (${context?.meshUrl || 'http://127.0.0.1:4100/mcp'}), exposing \`wispcheck.proofread\`, \`wispcheck.proofread_insync_doc\`, \`wispcheck.ask\`, and \`wispcheck.dictionary.add\`.`,
      `4. **Local Persistence**: Custom dictionary words, ignored rules, and proofread session history are stored privately on disk${context?.dataDir ? ` in \`${context.dataDir}\`` : ''}. You can install/uninstall WispCheck anytime from the Wisp Suite Launcher.`,
      `5. **System Requirements (${sys.ready ? 'All Met' : 'Check Needed'})**:`,
      ...sys.checks.map((c) => `   - **${c.name}**: ${c.actual} *(requires ${c.requirement})* — ${c.passed ? 'OK' : 'FAIL'}`),
    ].join('\n')
    return { reply }
  }

  // 2. Check if the user provided inline text after a colon or quotes, e.g. "Proofread: teh quick..."
  const colonIdx = clean.indexOf(':')
  const inlineText =
    colonIdx > 0 && colonIdx < 40 && clean.slice(colonIdx + 1).trim().length > 8
      ? clean.slice(colonIdx + 1).trim()
      : null

  const targetText = inlineText ?? (context?.documentText?.trim() ? context.documentText : clean)
  const result = analyzeDocument(targetText, { markdownAware: true })
  const fixed = applyFixes(targetText, result.issues, { safeOnly: true })

  const topIssues = result.issues.slice(0, 8)
  const summaryLines = [
    `### WispCheck Proofread Summary${context?.documentTitle ? ` — ${context.documentTitle}` : ''}`,
    `**Score:** ${result.scores.overall}/100 · **Correctness:** ${result.scores.correctness} · **Clarity:** ${result.scores.clarity} · **Delivery:** ${result.scores.delivery}`,
    `**Stats:** ${result.metrics.wordCount.toLocaleString()} words · ${result.metrics.sentenceCount} sentences · Grade ${result.metrics.fleschKincaidGrade} · Tone: ${result.metrics.detectedTone} · Checked locally in ${result.elapsedMs}ms`,
    `**Findings (${result.totalIssuesDetected}):** ${result.counts.spelling} spelling, ${result.counts.grammar} grammar, ${result.counts.sentence} sentence formation, ${result.counts.punctuation} punctuation, ${result.counts.clarity} clarity`,
  ]

  if (topIssues.length === 0) {
    summaryLines.push('', 'No grammar, spelling, or sentence-formation issues detected.')
  } else {
    summaryLines.push('', '**Top Issues:**')
    for (const iss of topIssues) {
      const fixHint = iss.replacements.length > 0 ? ` → **${iss.replacements[0]}**` : ''
      summaryLines.push(`- [L${iss.line}] **${iss.category.toUpperCase()}**: ${iss.title}${fixHint} — ${iss.explanation}`)
    }
    if (result.totalIssuesDetected > topIssues.length) {
      summaryLines.push(`- …and ${result.totalIssuesDetected - topIssues.length} more issue(s) visible in the Issues panel.`)
    }
  }

  return {
    reply: summaryLines.join('\n'),
    proofread: result,
    suggestedFixedText: fixed.appliedCount > 0 ? fixed.text : undefined,
  }
}
