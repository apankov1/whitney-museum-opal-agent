import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { DiscoveryToolParameter } from './types.js';

// --- Whitney API Constants ---

const WHITNEY_API_BASE = 'https://whitney.org/api';
const WHITNEY_API_PER_PAGE = 25;

// --- Interfaces ---

interface ExhibitionQueryParameters {
  status?: string;
  search?: string;
}

interface WhitneyExhibition {
  id: number;
  title: string;
  start_time: string | null;
  end_time: string | null;
  url: string | null;
  primary_text: string | null;
}

interface ExhibitionResult {
  count: number;
  exhibitions: Array<{
    id: number;
    title: string;
    dates: string;
    url: string;
    description: string;
  }>;
}

interface ArtworkSearchParameters {
  artist_name?: string;
  classification?: string;
  keyword?: string;
  on_view?: string;
}

interface ArtworkResult {
  count: number;
  artworks: Array<{
    id: number;
    title: string;
    artist: string;
    date: string;
    medium: string;
    classification: string;
    on_view: boolean;
    image_url: string | null;
    alt_text: string | null;
    visual_description: string | null;
  }>;
}

interface BrandVoiceParameters {
  content: string;
  content_type?: string;
}

interface BrandVoiceIssue {
  rule_id: string;
  severity: 'fail' | 'warn' | 'pass';
  original_text: string;
  issue: string;
  suggestion: string;
}

interface BrandVoiceResult {
  passed: boolean;
  overall_score: number;
  issues: BrandVoiceIssue[];
  summary: string;
}

interface AccessibilityParameters {
  content: string;
  target_reading_level?: string;
}

interface AccessibilityIssue {
  check_id: string;
  severity: 'fail' | 'warn' | 'pass';
  description: string;
  location: string;
  suggestion: string;
}

interface AccessibilityResult {
  passed: boolean;
  reading_grade_level: number;
  word_count: number;
  avg_sentence_length: number;
  issues: AccessibilityIssue[];
  summary: string;
}

// --- Whitney Brand Voice Rules ---

const TONE_RULE = {
  id: 'WBV-001',
  banned_patterns: [
    /\b(awesome|amazing|incredible|epic|insane|crazy)\b/gi,
    /!!+/g,
    /\b(gonna|wanna|gotta|kinda|sorta)\b/gi,
  ],
};

const JARGON_RULE = {
  id: 'WBV-002',
  jargon_patterns: [
    /\b(praxis|ontological|dialectic|hegemonic|liminal|phenomenological)\b/gi,
    /\b(oeuvre|mise[- ]en[- ]sc[eè]ne|tableau)\b/gi,
  ],
};

const INCLUSIVE_RULE = {
  id: 'WBV-003',
  exclusionary_patterns: [
    /\b(master(?:piece|work|ful|ly))\b/gi,
    /\b(seminal)\b/gi,
    /\b(exotic|primitive|tribal)\b/gi,
    /\b(the disabled|the handicapped|the blind|the deaf)\b/gi,
    /\b(crazy|insane|lame|dumb)\s+(art|work|piece|show)/gi,
  ],
};

const PASSIVE_RULE = {
  id: 'WBV-004',
  passive_pattern: /\b(is|are|was|were|been|being)\s+(being\s+)?\w+ed\b/gi,
};

const TERMINOLOGY_RULE = {
  id: 'WBV-005',
  patterns: [
    { find: /\bart piece(s)?\b/gi, replace: 'artwork' },
    { find: /\bart object(s)?\b/gi, replace: 'work' },
    { find: /\bexhibit\b(?!\s*(ion|ing|ed|s\b))/gi, replace: 'exhibition' },
  ],
};

// --- Accessibility Helpers ---

function countSyllables(word: string): number {
  const lower = word.toLowerCase().replace(/[^a-z]/g, '');
  if (lower.length <= 3) return 1;
  const count = lower.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '')
    .match(/[aeiouy]{1,2}/g)?.length ?? 0;
  return Math.max(count, 1);
}

function calculateFleschKincaid(text: string): { gradeLevel: number; sentences: number; words: number; avgSentenceLength: number } {
  const sentences = text.split(/[.!?]+/).filter(s => s.trim().length > 0);
  const words = text.split(/\s+/).filter(w => w.replace(/[^a-zA-Z]/g, '').length > 0);
  const totalSyllables = words.reduce((sum, w) => sum + countSyllables(w), 0);

  const sentenceCount = Math.max(sentences.length, 1);
  const wordCount = Math.max(words.length, 1);
  const avgSentenceLength = wordCount / sentenceCount;
  const avgSyllablesPerWord = totalSyllables / wordCount;

  const gradeLevel = 0.39 * avgSentenceLength + 11.8 * avgSyllablesPerWord - 15.59;

  return {
    gradeLevel: Math.round(Math.max(gradeLevel, 0) * 10) / 10,
    sentences: sentenceCount,
    words: wordCount,
    avgSentenceLength: Math.round(avgSentenceLength * 10) / 10,
  };
}

// --- Whitney API Helper ---

async function fetchWhitneyApi(endpoint: string, params: URLSearchParams): Promise<Record<string, unknown>[]> {
  params.append('per_page', String(WHITNEY_API_PER_PAGE));
  const url = `${WHITNEY_API_BASE}/${endpoint}?${params.toString()}`;

  const response = await fetch(url, {
    headers: { 'Accept': 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`Whitney API error: ${response.status} ${response.statusText}`);
  }

  const responseBody = await response.text();
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(responseBody);
  } catch {
    throw new Error(`Whitney API returned invalid JSON (${responseBody.substring(0, 100)})`);
  }

  const rawData = parsed.data;
  if (!Array.isArray(rawData)) {
    throw new Error(`Unexpected API response shape: ${JSON.stringify(Object.keys(parsed))}`);
  }

  return rawData.map((item: Record<string, unknown>) =>
    (item.attributes ?? item) as Record<string, unknown>,
  );
}

// --- Tool Implementations ---

async function getExhibitions(parameters: ExhibitionQueryParameters): Promise<ExhibitionResult> {
  const { status = 'current', search } = parameters;
  const now = new Date().toISOString();

  const params = new URLSearchParams();

  if (status === 'current') {
    params.append('q[start_time_lteq]', now);
    params.append('q[end_time_gteq]', now);
  } else if (status === 'upcoming') {
    params.append('q[start_time_gt]', now);
    params.append('q[s]', 'start_time+asc');
  } else if (status === 'past') {
    params.append('q[end_time_lt]', now);
    params.append('q[s]', 'end_time+desc');
  }

  if (search) {
    params.append('q[title_cont]', search);
  }

  const rawData = await fetchWhitneyApi('exhibitions', params);

  const exhibitions = rawData.map((ex) => {
    const startTime = ex.start_time as string | null;
    const endTime = ex.end_time as string | null;
    const primaryText = ex.primary_text as string | null;
    const exUrl = ex.url as string | null;
    const exId = ex.id as number;
    const exTitle = ex.title as string;

    const startDate = startTime ? new Date(startTime).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'TBD';
    const endDate = endTime ? new Date(endTime).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Ongoing';

    const description = primaryText
      ? primaryText.replace(/<[^>]*>/g, '').trim().substring(0, 500)
      : 'No description available';

    return {
      id: exId,
      title: exTitle,
      dates: `${startDate} – ${endDate}`,
      url: exUrl ? `https://whitney.org${exUrl}` : `https://whitney.org/exhibitions/${exId}`,
      description,
    };
  });

  return { count: exhibitions.length, exhibitions };
}

async function searchCollection(parameters: ArtworkSearchParameters): Promise<ArtworkResult> {
  const { artist_name, classification, keyword, on_view } = parameters;

  const params = new URLSearchParams();

  if (artist_name) {
    params.append('q[display_artist_text_cont]', artist_name);
  }
  if (classification) {
    params.append('q[classification_cont]', classification);
  }
  if (keyword) {
    params.append('q[title_cont]', keyword);
  }
  if (on_view === 'true') {
    params.append('q[on_view_true]', '1');
  }

  const rawData = await fetchWhitneyApi('artworks', params);

  const artworks = rawData.slice(0, 20).map((work) => {
    return {
      id: work.id as number,
      title: (work.title as string) || 'Untitled',
      artist: (work.display_artist_text as string) || 'Unknown',
      date: (work.display_date as string) || '',
      medium: (work.medium as string) || '',
      classification: (work.classification as string) || '',
      on_view: (work.on_view as boolean) || false,
      image_url: Array.isArray(work.images) && work.images.length > 0 ? (work.images[0] as Record<string, string>).url : null,
      alt_text: (work.alt_text as string) || (work.ai_alt_text as string) || null,
      visual_description: (work.visual_description as string) || null,
    };
  });

  return { count: artworks.length, artworks };
}

async function checkBrandVoice(parameters: BrandVoiceParameters): Promise<BrandVoiceResult> {
  const { content, content_type = 'web_copy' } = parameters;

  if (!content || content.trim().length === 0) {
    throw new Error('Content is required and must not be empty');
  }

  const issues: BrandVoiceIssue[] = [];

  // WBV-001: Institutional tone
  for (const pattern of TONE_RULE.banned_patterns) {
    const matches = content.match(pattern);
    if (matches) {
      for (const match of matches) {
        issues.push({
          rule_id: 'WBV-001',
          severity: content_type === 'social_post' ? 'warn' : 'fail',
          original_text: match,
          issue: `Casual language "${match}" undermines institutional voice`,
          suggestion: 'Replace with more measured language appropriate for a major museum',
        });
      }
    }
  }

  // WBV-002: Academic jargon
  for (const pattern of JARGON_RULE.jargon_patterns) {
    const matches = content.match(pattern);
    if (matches) {
      for (const match of matches) {
        issues.push({
          rule_id: 'WBV-002',
          severity: content_type === 'press_release' ? 'warn' : 'fail',
          original_text: match,
          issue: `Academic jargon "${match}" may exclude general audiences`,
          suggestion: 'Use a plain-language equivalent accessible to all visitors',
        });
      }
    }
  }

  // WBV-003: Inclusive language
  for (const pattern of INCLUSIVE_RULE.exclusionary_patterns) {
    const matches = content.match(pattern);
    if (matches) {
      for (const match of matches) {
        issues.push({
          rule_id: 'WBV-003',
          severity: 'fail',
          original_text: match,
          issue: `Term "${match}" has exclusionary connotations`,
          suggestion: 'Use contemporary inclusive alternatives per Whitney DEI guidelines',
        });
      }
    }
  }

  // WBV-004: Passive voice (warn only, don't fail)
  const passiveMatches = content.match(PASSIVE_RULE.passive_pattern);
  if (passiveMatches && passiveMatches.length > 2) {
    issues.push({
      rule_id: 'WBV-004',
      severity: 'warn',
      original_text: `${passiveMatches.length} passive constructions detected`,
      issue: 'Heavy use of passive voice weakens the copy',
      suggestion: 'Rewrite key sentences in active voice for more direct engagement',
    });
  }

  // WBV-005: Terminology consistency
  for (const rule of TERMINOLOGY_RULE.patterns) {
    const matches = content.match(rule.find);
    if (matches) {
      for (const match of matches) {
        issues.push({
          rule_id: 'WBV-005',
          severity: 'warn',
          original_text: match,
          issue: `Non-standard terminology: "${match}"`,
          suggestion: `Use "${rule.replace}" per Whitney style guide`,
        });
      }
    }
  }

  // Score: start at 100, deduct per issue
  const deductions = issues.reduce((sum, issue) => {
    if (issue.severity === 'fail') return sum + 15;
    if (issue.severity === 'warn') return sum + 5;
    return sum;
  }, 0);
  const score = Math.max(0, 100 - deductions);

  const failCount = issues.filter(i => i.severity === 'fail').length;
  const warnCount = issues.filter(i => i.severity === 'warn').length;

  let summary: string;
  if (issues.length === 0) {
    summary = 'Content fully aligns with Whitney Museum brand voice guidelines.';
  } else if (failCount > 0) {
    summary = `${failCount} issue(s) require revision before publication. ${warnCount} additional warning(s) to consider.`;
  } else {
    summary = `No blockers found. ${warnCount} minor suggestion(s) to strengthen brand alignment.`;
  }

  return { passed: failCount === 0, overall_score: score, issues, summary };
}

async function checkAccessibility(parameters: AccessibilityParameters): Promise<AccessibilityResult> {
  const { content, target_reading_level = '8' } = parameters;
  const targetGrade = parseInt(target_reading_level, 10) || 8;

  if (!content || content.trim().length === 0) {
    throw new Error('Content is required and must not be empty');
  }

  const issues: AccessibilityIssue[] = [];
  const stats = calculateFleschKincaid(content);

  // ACC-001: Reading level
  if (stats.gradeLevel > targetGrade + 2) {
    issues.push({
      check_id: 'ACC-001',
      severity: 'fail',
      description: `Reading level (grade ${stats.gradeLevel}) is significantly above target (grade ${targetGrade})`,
      location: 'Overall document',
      suggestion: 'Shorten sentences, replace multi-syllable words with simpler alternatives, and break up complex ideas',
    });
  } else if (stats.gradeLevel > targetGrade) {
    issues.push({
      check_id: 'ACC-001',
      severity: 'warn',
      description: `Reading level (grade ${stats.gradeLevel}) is slightly above target (grade ${targetGrade})`,
      location: 'Overall document',
      suggestion: 'Consider simplifying a few longer sentences to improve accessibility',
    });
  }

  // ACC-002: Long sentences (>30 words)
  const sentences = content.split(/[.!?]+/).filter(s => s.trim().length > 0);
  const longSentences = sentences.filter(s => s.trim().split(/\s+/).length > 30);
  if (longSentences.length > 0) {
    issues.push({
      check_id: 'ACC-002',
      severity: longSentences.length > 2 ? 'fail' : 'warn',
      description: `${longSentences.length} sentence(s) exceed 30 words`,
      location: longSentences.map(s => `"${s.trim().substring(0, 50)}..."`).join('; '),
      suggestion: 'Break long sentences into two or use bullet points for lists',
    });
  }

  // ACC-003: Walls of text (>150 words without paragraph break)
  const paragraphs = content.split(/\n\s*\n/).filter(p => p.trim().length > 0);
  const longParagraphs = paragraphs.filter(p => p.trim().split(/\s+/).length > 150);
  if (longParagraphs.length > 0) {
    issues.push({
      check_id: 'ACC-003',
      severity: 'warn',
      description: `${longParagraphs.length} paragraph(s) exceed 150 words without a break`,
      location: 'Document structure',
      suggestion: 'Add paragraph breaks or subheadings every 100-150 words for scannability',
    });
  }

  // ACC-004: Unexplained abbreviations
  const acronymPattern = /\b[A-Z]{2,6}\b/g;
  const acronyms = content.match(acronymPattern) ?? [];
  const commonAcronyms = new Set(['US', 'USA', 'NYC', 'NY', 'AM', 'PM', 'EST', 'PST', 'PDF', 'FAQ', 'ID']);
  const unexplained = [...new Set(acronyms)].filter(a => {
    if (commonAcronyms.has(a)) return false;
    const definitionPattern = new RegExp(`\\(${a}\\)`, 'g');
    return !definitionPattern.test(content);
  });

  if (unexplained.length > 0) {
    issues.push({
      check_id: 'ACC-004',
      severity: 'warn',
      description: `Abbreviation(s) used without definition: ${unexplained.join(', ')}`,
      location: 'Throughout content',
      suggestion: 'Define each abbreviation on first use — e.g., "Whitney Museum of American Art (WMAA)"',
    });
  }

  // ACC-005: Image references without alt-text indicators
  const imageRefs = content.match(/\b(image|photo|photograph|figure|fig\.|illustration|painting|sculpture)\b/gi);
  const altTextIndicators = content.match(/\b(alt[- ]?text|image description|described as|depicting|shows)\b/gi);
  if (imageRefs && imageRefs.length > 0 && (!altTextIndicators || altTextIndicators.length === 0)) {
    issues.push({
      check_id: 'ACC-005',
      severity: 'warn',
      description: `Content references ${imageRefs.length} image(s) but includes no descriptive language`,
      location: 'Image references',
      suggestion: 'Include visual descriptions for referenced artworks — essential for screen readers and visually impaired visitors',
    });
  }

  const failCount = issues.filter(i => i.severity === 'fail').length;
  const warnCount = issues.filter(i => i.severity === 'warn').length;

  let summary: string;
  if (issues.length === 0) {
    summary = `Content meets accessibility standards. Reading level: grade ${stats.gradeLevel} (target: ${targetGrade}).`;
  } else if (failCount > 0) {
    summary = `${failCount} accessibility issue(s) need attention. Reading level: grade ${stats.gradeLevel} (target: ${targetGrade}).`;
  } else {
    summary = `No blockers. ${warnCount} suggestion(s) to improve accessibility. Reading level: grade ${stats.gradeLevel} (target: ${targetGrade}).`;
  }

  return {
    passed: failCount === 0,
    reading_grade_level: stats.gradeLevel,
    word_count: stats.words,
    avg_sentence_length: stats.avgSentenceLength,
    issues,
    summary,
  };
}

// --- Tool Metadata (replaces @tool decorators for /discovery) ---

interface ToolDefinition {
  name: string;
  description: string;
  parameters: DiscoveryToolParameter[];
  handler: (params: Record<string, unknown>) => Promise<unknown>;
}

const TOOLS: ToolDefinition[] = [
  {
    name: 'get_exhibitions',
    description: "Fetches exhibition data from the Whitney Museum's public API (whitney.org/api). Returns current, upcoming, or past exhibitions with titles, dates, URLs, and curatorial descriptions. The Whitney API is public and requires no authentication.",
    parameters: [
      { name: 'status', description: "Filter by exhibition status: 'current' (on view now), 'upcoming' (future start date), 'past' (already closed). Defaults to 'current'.", type: 'string', required: false },
      { name: 'search', description: 'Search exhibitions by title or keyword (e.g. artist name, theme).', type: 'string', required: false },
    ],
    handler: getExhibitions as (params: Record<string, unknown>) => Promise<unknown>,
  },
  {
    name: 'search_collection',
    description: "Searches the Whitney Museum's permanent collection (26,995+ works by 4,000+ artists) via their public API. Returns artwork metadata including title, artist, medium, classification, on-view status, and accessibility fields.",
    parameters: [
      { name: 'artist_name', description: "Search by artist name (e.g. 'Edward Hopper'). Partial matches supported.", type: 'string', required: false },
      { name: 'classification', description: "Filter by artwork type: 'Paintings', 'Prints', 'Drawings', 'Photographs', 'Sculpture', 'Installations', 'Video', 'Digital Art', 'Film', 'Textiles'.", type: 'string', required: false },
      { name: 'keyword', description: 'Search across titles and descriptions.', type: 'string', required: false },
      { name: 'on_view', description: "Set to 'true' to only return works currently on display.", type: 'string', required: false },
    ],
    handler: searchCollection as (params: Record<string, unknown>) => Promise<unknown>,
  },
  {
    name: 'check_brand_voice',
    description: 'Checks text content against the Whitney Museum brand voice guidelines. Evaluates institutional tone, accessible language, inclusive terminology, active voice, and consistent terminology. Returns a scored assessment with issues and suggestions.',
    parameters: [
      { name: 'content', description: 'The text content to check against Whitney brand voice guidelines.', type: 'string', required: true },
      { name: 'content_type', description: "Content type: 'wall_text', 'web_copy', 'email', 'social_post', 'membership', 'press_release'. Adjusts sensitivity.", type: 'string', required: false },
    ],
    handler: (params) => checkBrandVoice(params as unknown as BrandVoiceParameters),
  },
  {
    name: 'check_accessibility',
    description: 'Evaluates text content for accessibility and readability. Calculates Flesch-Kincaid reading grade level, flags long sentences, detects missing alt-text indicators, checks for unexplained abbreviations, and identifies walls of text. Default target: 8th grade.',
    parameters: [
      { name: 'content', description: 'The text content to evaluate for accessibility and readability.', type: 'string', required: true },
      { name: 'target_reading_level', description: "Target Flesch-Kincaid grade level. Default '8'. Use '6' for children's programs, '10' for scholarly.", type: 'string', required: false },
    ],
    handler: (params) => checkAccessibility(params as unknown as AccessibilityParameters),
  },
];

// --- Precomputed discovery response ---

const DISCOVERY_RESPONSE = {
  schema_version: '1.0',
  tools: TOOLS.map(({ handler: _handler, ...meta }) => meta),
};

// --- Hono App ---

const app = new Hono();
app.use('*', cors());

app.get('/', (c) => {
  return c.json({ status: 'ok', service: 'whitney-content-tools', tools: TOOLS.map(t => t.name) });
});

// Discovery endpoint (Opal SDK pattern) + registry alias (raw HTTP pattern)
app.get('/discovery', (c) => c.json(DISCOVERY_RESPONSE));
app.get('/registry', (c) => c.json(DISCOVERY_RESPONSE));

// Per-tool execution routes
for (const toolDef of TOOLS) {
  app.post(`/tools/${toolDef.name}`, async (c) => {
    try {
      const body = await c.req.json();
      const params = body.parameters ?? body;
      const result = await toolDef.handler(params);
      return c.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      return c.json({ error: message }, 500);
    }
  });
}

export default app;
