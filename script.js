/* =========================================================
   CareerPilot AI — Core Application Logic (Vanilla JS)
   Real Resume Parsing (PDF.js + Mammoth.js)
   Evidence-Based ATS Scoring & Live Public Job APIs
   ========================================================= */

if (window.pdfjsLib) {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

const STORAGE_KEY = 'careerpilot_ai_state_v1';

const TECH_SKILLS_DB = [
  'javascript', 'typescript', 'python', 'java', 'c#', 'c++', 'sql', 'mysql', 'postgresql',
  'html', 'css', 'react', 'angular', 'vue', 'node.js', 'express', 'rest api', 'graphql',
  'git', 'github', 'docker', 'kubernetes', 'aws', 'azure', 'gcp', 'linux', 'windows server',
  'active directory', 'microsoft teams', 'office 365', 'microsoft 365', 'sharepoint',
  'powershell', 'bash', 'networking', 'tcp/ip', 'dns', 'dhcp', 'vpn', 'firewall',
  'servicenow', 'jira', 'zendesk', 'itil', 'troubleshooting', 'technical support',
  'excel', 'power bi', 'tableau', 'machine learning', 'data analysis', 'devops', 'ci/cd'
];

const SOFT_SKILLS_DB = [
  'communication', 'teamwork', 'collaboration', 'leadership', 'problem solving',
  'time management', 'adaptability', 'critical thinking', 'customer service',
  'stakeholder management', 'mentoring', 'analytical', 'attention to detail'
];

const ACTION_VERBS = [
  'led', 'built', 'developed', 'managed', 'implemented', 'resolved', 'configured',
  'automated', 'improved', 'reduced', 'increased', 'supported', 'troubleshot',
  'deployed', 'designed', 'optimized', 'maintained', 'coordinated', 'delivered'
];

const defaultState = {
  user: null,
  resume: { fileName: '', fileSize: 0, text: '', updatedText: '' },
  analysis: null,
  suggestions: [],
  jobs: [],
  savedJobIds: [],
  applications: [],
  autoApply: { status: 'Disabled', roles: '', location: '', minMatch: 75, maxDay: 10, excluded: '', workMode: 'Any', consent: false },
  alerts: { email: '', freq: 'daily', jobs: true, apps: true, resume: true },
  theme: 'light'
};

let state = loadState();

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...defaultState, ...JSON.parse(raw) } : { ...defaultState };
  } catch {
    return { ...defaultState };
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function showToast(msg) {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

function setLoading(isLoading, text = 'Processing...') {
  const overlay = document.getElementById('loading-overlay');
  document.getElementById('loading-text').textContent = text;
  overlay.classList.toggle('hidden', !isLoading);
}

/* ---------- Theme ---------- */
function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  document.getElementById('theme-icon').textContent = theme === 'dark' ? '☀️' : '🌙';
  saveState();
}

/* ---------- Navigation ---------- */
function showDashboard(tab = 'overview') {
  document.getElementById('landing-view').classList.add('hidden');
  document.getElementById('public-nav').classList.add('hidden');
  document.getElementById('dashboard-view').classList.remove('hidden');
  document.getElementById('btn-open-auth').classList.add('hidden');
  document.getElementById('btn-go-dashboard').classList.remove('hidden');
  switchTab(tab);
  renderAll();
}

function showLanding() {
  document.getElementById('dashboard-view').classList.add('hidden');
  document.getElementById('landing-view').classList.remove('hidden');
  document.getElementById('public-nav').classList.remove('hidden');
  document.getElementById('btn-open-auth').classList.toggle('hidden', !!state.user);
  document.getElementById('btn-go-dashboard').classList.toggle('hidden', !state.user);
}

function switchTab(tabName) {
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach(panel => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });
}

/* ---------- Auth Modal ---------- */
let isSignupMode = false;
function openAuthModal() {
  document.getElementById('auth-modal').classList.remove('hidden');
}
function closeAuthModal() {
  document.getElementById('auth-modal').classList.add('hidden');
}

/* ---------- Resume File Parsing ---------- */
async function handleResumeFile(file) {
  if (!file) return;
  const maxBytes = 5 * 1024 * 1024;
  if (file.size > maxBytes) {
    showToast('File exceeds 5 MB limit.');
    return;
  }
  const ext = file.name.split('.').pop().toLowerCase();
  if (!['pdf', 'docx', 'txt'].includes(ext)) {
    showToast('Unsupported format. Please upload PDF, DOCX, or TXT.');
    return;
  }

  setLoading(true, `Extracting text from ${file.name}...`);
  try {
    let text = '';
    if (ext === 'txt') {
      text = await file.text();
    } else if (ext === 'pdf') {
      if (!window.pdfjsLib) throw new Error('PDF.js failed to load.');
      const arrayBuffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      const pages = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        pages.push(content.items.map(it => it.str).join(' '));
      }
      text = pages.join('\n');
    } else if (ext === 'docx') {
      if (!window.mammoth) throw new Error('Mammoth.js failed to load.');
      const arrayBuffer = await file.arrayBuffer();
      const result = await mammoth.extractRawText({ arrayBuffer });
      text = result.value || '';
    }

    text = text.replace(/\r/g, '').trim();
    if (!text || text.length < 30) {
      throw new Error('Could not extract readable text. If this is a scanned image PDF, please upload a text-based PDF, DOCX, or TXT.');
    }

    state.resume = {
      fileName: file.name,
      fileSize: file.size,
      text,
      updatedText: text
    };
    runResumeAnalysis(text);
    saveState();
    renderAll();
    showToast('Resume parsed and analyzed successfully!');
    switchTab('analysis');
  } catch (err) {
    showToast(err.message || 'Error reading resume file.');
  } finally {
    setLoading(false);
  }
}

/* ---------- Deterministic A–Z Analysis & ATS Scoring ---------- */
function runResumeAnalysis(text) {
  const lower = text.toLowerCase();
  const words = text.split(/\s+/).filter(Boolean);

  const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const phoneMatch = text.match(/(\+?\d[\d\s\-()]{8,16}\d)/);
  const linkedinMatch = text.match(/linkedin\.com\/in\/[a-zA-Z0-9_-]+/i);

  const foundTech = TECH_SKILLS_DB.filter(s => lower.includes(s));
  const foundSoft = SOFT_SKILLS_DB.filter(s => lower.includes(s));
  const foundVerbs = ACTION_VERBS.filter(v => new RegExp(`\\b${v}\\b`, 'i').test(lower));

  const sections = {
    summary: /(summary|objective|profile)/i.test(text),
    experience: /(experience|employment|work history)/i.test(text),
    education: /(education|university|degree|bachelor|master|b\.tech|b\.sc)/i.test(text),
    skills: /(skills|technologies|competencies)/i.test(text),
    projects: /(projects|portfolio)/i.test(text),
    certifications: /(certifications?|licenses?)/i.test(text)
  };

  const hasMetrics = /\b\d+%|\b\d+\+\s*(years?|users?|clients?|tickets?)/i.test(text);
  const yearMatches = text.match(/\b(19|20)\d{2}\b/g) || [];

  // Explainable Scoring (Out of 100)
  const deductions = [];
  let contactScore = 0;
  if (emailMatch) contactScore += 6; else deductions.push('Missing email address (-6 pts).');
  if (phoneMatch) contactScore += 4; else deductions.push('Missing phone number (-4 pts).');

  let structureScore = 0;
  if (sections.summary) structureScore += 5; else deductions.push('No clear Professional Summary section detected (-5 pts).');
  if (sections.experience) structureScore += 7; else deductions.push('No Experience section heading detected (-7 pts).');
  if (sections.education) structureScore += 4; else deductions.push('No Education section detected (-4 pts).');
  if (sections.skills) structureScore += 4; else deductions.push('No dedicated Skills section detected (-4 pts).');

  let keywordScore = Math.min(25, Math.round((foundTech.length / 8) * 25));
  if (foundTech.length < 8) {
    deductions.push(`Only ${foundTech.length} recognized technical keywords found; aim for 8+ relevant skills (-${25 - keywordScore} pts).`);
  }

  let readabilityScore = 0;
  if (words.length >= 200 && words.length <= 1200) {
    readabilityScore = 20;
  } else {
    readabilityScore = 12;
    deductions.push(`Word count (${words.length}) is outside the typical 200–1200 word range (-8 pts).`);
  }

  let impactScore = 0;
  if (foundVerbs.length >= 4) impactScore += 10;
  else {
    impactScore += foundVerbs.length * 2;
    deductions.push(`Few strong action verbs detected (${foundVerbs.length}) (-${10 - foundVerbs.length * 2} pts).`);
  }
  if (hasMetrics) impactScore += 15;
  else deductions.push('No measurable metrics (e.g., %, count of users/tickets) detected (-15 pts). Add only real numbers you can verify.');

  const totalScore = Math.min(100, contactScore + structureScore + keywordScore + readabilityScore + impactScore);

  const firstLine = text.split('\n').map(l => l.trim()).find(Boolean) || 'Not detected';

  state.analysis = {
    candidateName: firstLine.length <= 50 ? firstLine : 'Check first line of resume',
    email: emailMatch ? emailMatch[0] : 'Not detected',
    phone: phoneMatch ? phoneMatch[0] : 'Not detected',
    linkedin: linkedinMatch ? linkedinMatch[0] : 'Not detected',
    wordCount: words.length,
    yearRange: yearMatches.length >= 2 ? `${Math.min(...yearMatches)}–${Math.max(...yearMatches)}` : 'Not clearly specified',
    techSkills: foundTech,
    softSkills: foundSoft,
    actionVerbs: foundVerbs,
    sections,
    categories: [
      { label: 'Contact Information', score: contactScore, max: 10 },
      { label: 'Resume Structure', score: structureScore, max: 20 },
      { label: 'Keyword & Skill Relevance', score: keywordScore, max: 25 },
      { label: 'Length & Readability', score: readabilityScore, max: 20 },
      { label: 'Action Verbs & Impact', score: impactScore, max: 25 }
    ],
    deductions,
    totalScore
  };

  buildSuggestions(text);
}

function buildSuggestions(text) {
  const suggestions = [];
  const weakPhrases = [
    {
      match: 'responsible for',
      issue: 'Passive phrasing reduces clarity and ATS impact.',
      suggestion: 'Managed and supported',
      section: 'Professional Experience',
      reason: 'Replaces passive language with active ownership.',
      priority: 'High'
    },
    {
      match: 'worked on',
      issue: 'Vague action verb.',
      suggestion: 'Implemented and maintained',
      section: 'Professional Experience',
      reason: 'Communicates concrete technical contribution.',
      priority: 'Medium'
    },
    {
      match: 'helped with',
      issue: 'Understates your direct contribution.',
      suggestion: 'Collaborated to deliver',
      section: 'Professional Experience',
      reason: 'Improves professional tone while staying truthful.',
      priority: 'Medium'
    }
  ];

  let idx = 1;
  weakPhrases.forEach(wp => {
    const regex = new RegExp(`([^.\n]*\\b${wp.match}\\b[^.\n]*)`, 'i');
    const found = text.match(regex);
    if (found) {
      const existing = found[1].trim();
      const replaced = existing.replace(new RegExp(wp.match, 'i'), wp.suggestion);
      suggestions.push({
        id: `sug-${idx++}`,
        existing,
        issue: wp.issue,
        suggested: replaced,
        section: wp.section,
        reason: wp.reason,
        priority: wp.priority,
        status: 'pending'
      });
    }
  });

  if (!state.analysis.sections.summary) {
    suggestions.push({
      id: `sug-${idx++}`,
      existing: '(No Professional Summary section found)',
      issue: 'Recruiters scan the top summary first.',
      suggested: `Professional Summary:\nResults-oriented professional with verified skills in ${(state.analysis.techSkills.slice(0, 5).join(', ') || 'your core domain')}. Seeking to contribute to a high-impact team.`,
      section: 'Header / Summary',
      reason: 'Adds a clear keyword-rich introduction without inventing metrics.',
      priority: 'High',
      status: 'pending'
    });
  }

  state.suggestions = suggestions;
  rebuildUpdatedResume();
}

function rebuildUpdatedResume() {
  let updated = state.resume.text || '';
  state.suggestions.forEach(s => {
    if (s.status === 'accepted') {
      if (s.existing.startsWith('(No ')) {
        updated = `${s.suggested}\n\n${updated}`;
      } else if (updated.includes(s.existing)) {
        updated = updated.replace(s.existing, s.suggested);
      }
    }
  });
  state.resume.updatedText = updated;
}

/* ---------- Live Public Job Discovery ---------- */
async function fetchLiveJobs() {
  const statusEl = document.getElementById('jobs-status-msg');
  setLoading(true, 'Fetching genuine openings from public job boards...');
  statusEl.textContent = '';

  const collected = [];
  const candidateSkills = state.analysis?.techSkills || [];
  const query = candidateSkills[0] || '';

  // 1. Remotive Public API (CORS-friendly)
  try {
    const res = await fetch(`https://remotive.com/api/remote-jobs?limit=20${query ? `&search=${encodeURIComponent(query)}` : ''}`);
    if (res.ok) {
      const data = await res.json();
      (data.jobs || []).forEach(j => {
        collected.push({
          id: `rem-${j.id}`,
          title: j.title,
          company: j.company_name,
          location: j.candidate_required_location || 'Remote',
          workMode: 'Remote',
          salary: j.salary || 'Not disclosed',
          date: (j.publication_date || '').slice(0, 10),
          url: j.url,
          source: 'Remotive',
          description: (j.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
        });
      });
    }
  } catch {
    statusEl.textContent += 'Remotive feed temporarily unreachable. ';
  }

  // 2. Arbeitnow Public API (CORS-friendly)
  try {
    const res = await fetch('https://www.arbeitnow.com/api/job-board-api');
    if (res.ok) {
      const data = await res.json();
      (data.data || []).slice(0, 20).forEach((j, idx) => {
        collected.push({
          id: `arb-${j.slug || idx}`,
          title: j.title,
          company: j.company_name,
          location: j.location || (j.remote ? 'Remote' : 'Unspecified'),
          workMode: j.remote ? 'Remote' : 'Onsite/Hybrid',
          salary: 'Not disclosed',
          date: j.created_at ? new Date(j.created_at * 1000).toISOString().slice(0, 10) : '',
          url: j.url,
          source: 'Arbeitnow',
          description: (j.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
        });
      });
    }
  } catch {
    statusEl.textContent += 'Arbeitnow feed temporarily unreachable. ';
  }

  // Compute transparent skill match score
  state.jobs = collected.map(job => {
    const jobText = `${job.title} ${job.description}`.toLowerCase();
    const required = TECH_SKILLS_DB.filter(sk => jobText.includes(sk));
    const matched = required.filter(sk => candidateSkills.includes(sk));
    const missing = required.filter(sk => !candidateSkills.includes(sk));
    const matchPct = required.length
      ? Math.round((matched.length / required.length) * 100)
      : (candidateSkills.length ? 50 : 0);

    return { ...job, required, matched, missing, matchPct };
  }).sort((a, b) => b.matchPct - a.matchPct);

  saveState();
  setLoading(false);
  renderJobs();
  renderSkillGap();
  updateStats();
  statusEl.textContent = `Loaded ${state.jobs.length} live jobs from public feeds.` + (statusEl.textContent ? ` (${statusEl.textContent.trim()})` : '');
  showToast(`Fetched ${state.jobs.length} live job listings!`);
}

/* ---------- Rendering Functions ---------- */
function renderAll() {
  document.getElementById('overview-user-name').textContent = state.user?.name || 'Job Seeker';
  if (state.user) {
    document.getElementById('prof-name').value = state.user.name || '';
    document.getElementById('prof-email').value = state.user.email || '';
    document.getElementById('prof-location').value = state.user.location || '';
    document.getElementById('alert-email').value = state.alerts.email || state.user.email || '';
  }
  updateStats();
  renderResumeCard();
  renderAnalysis();
  renderSuggestions();
  renderJobs();
  renderSavedJobs();
  renderTracker();
  renderSkillGap();
  document.getElementById('aa-status-badge').textContent = state.autoApply.status;
}

function updateStats() {
  document.getElementById('stat-ats').textContent = state.analysis ? `${state.analysis.totalScore}/100` : '--/100';
  document.getElementById('stat-skills').textContent = state.analysis ? state.analysis.techSkills.length : 0;
  document.getElementById('stat-jobs').textContent = state.jobs.length;
  document.getElementById('stat-apps').textContent = state.applications.length;
}

function renderResumeCard() {
  const card = document.getElementById('resume-meta-card');
  if (!state.resume.text) {
    card.classList.add('hidden');
    return;
  }
  card.classList.remove('hidden');
  document.getElementById('resume-filename').textContent = state.resume.fileName;
  document.getElementById('resume-file-info').textContent = `${(state.resume.fileSize / 1024).toFixed(1)} KB • ${state.analysis?.wordCount || 0} words`;
  document.getElementById('raw-resume-text').value = state.resume.text;
}

function renderAnalysis() {
  const empty = document.getElementById('analysis-empty');
  const results = document.getElementById('analysis-results');
  if (!state.analysis) {
    empty.classList.remove('hidden');
    results.classList.add('hidden');
    return;
  }
  empty.classList.add('hidden');
  results.classList.remove('hidden');

  const a = state.analysis;
  document.getElementById('ats-total-score').textContent = a.totalScore;

  document.getElementById('ats-categories').innerHTML = a.categories.map(c => {
    const pct = Math.round((c.score / c.max) * 100);
    return `
      <div class="bar-row">
        <div class="bar-label"><span>${c.label}</span><span>${c.score} / ${c.max}</span></div>
        <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
      </div>`;
  }).join('');

  document.getElementById('analysis-candidate-info').innerHTML = `
    <li><strong>Name (inferred):</strong> ${escapeHtml(a.candidateName)}</li>
    <li><strong>Email:</strong> ${escapeHtml(a.email)}</li>
    <li><strong>Phone:</strong> ${escapeHtml(a.phone)}</li>
    <li><strong>LinkedIn:</strong> ${escapeHtml(a.linkedin)}</li>
    <li><strong>Word Count:</strong> ${a.wordCount}</li>
    <li><strong>Year Range Detected:</strong> ${a.yearRange}</li>
  `;

  document.getElementById('analysis-deductions').innerHTML = a.deductions.length
    ? a.deductions.map(d => `<li>• ${escapeHtml(d)}</li>`).join('')
    : '<li>No major deductions detected.</li>';

  document.getElementById('analysis-tech-skills').innerHTML = a.techSkills.length
    ? a.techSkills.map(s => `<span class="tag">${escapeHtml(s)}</span>`).join('')
    : '<span class="muted">No recognized technical skills matched.</span>';

  document.getElementById('analysis-soft-skills').innerHTML = [...a.softSkills, ...a.actionVerbs].length
    ? [...a.softSkills, ...a.actionVerbs].map(s => `<span class="tag">${escapeHtml(s)}</span>`).join('')
    : '<span class="muted">None detected.</span>';
}

function renderSuggestions() {
  const container = document.getElementById('suggestions-container');
  if (!state.suggestions.length) {
    container.innerHTML = `<div class="card"><p class="muted">${state.resume.text ? 'No passive phrases or missing summary issues flagged.' : 'Upload a resume to see personalized suggestions.'}</p></div>`;
  } else {
    container.innerHTML = state.suggestions.map(s => `
      <div class="card suggestion-card ${s.status}">
        <div class="flex-between">
          <strong>${escapeHtml(s.section)}</strong>
          <span class="priority-badge">${s.priority} Priority • ${s.status.toUpperCase()}</span>
        </div>
        <p class="mt-1"><strong>Existing:</strong> ${escapeHtml(s.existing)}</p>
        <p><strong>Issue:</strong> ${escapeHtml(s.issue)}</p>
        <p><strong>Suggested:</strong> ${escapeHtml(s.suggested)}</p>
        <p class="muted">Reason: ${escapeHtml(s.reason)}</p>
        <div class="btn-row mt-1">
          <button class="btn btn-primary btn-sm" onclick="updateSuggestion('${s.id}', 'accepted')">Accept</button>
          <button class="btn btn-outline btn-sm" onclick="updateSuggestion('${s.id}', 'rejected')">Reject</button>
        </div>
      </div>
    `).join('');
  }
  document.getElementById('updated-resume-preview').textContent = state.resume.updatedText || 'Upload a resume to preview updates.';
}

window.updateSuggestion = function (id, status) {
  const s = state.suggestions.find(x => x.id === id);
  if (!s) return;
  s.status = status;
  rebuildUpdatedResume();
  saveState();
  renderSuggestions();
  showToast(`Suggestion ${status}.`);
};

function renderJobs() {
  const list = document.getElementById('jobs-list');
  const q = (document.getElementById('job-search-input').value || '').toLowerCase();
  const minMatch = Number(document.getElementById('job-min-match').value || 0);
  const src = document.getElementById('job-source-select').value;

  const filtered = state.jobs.filter(j => {
    const matchText = `${j.title} ${j.company} ${j.description}`.toLowerCase().includes(q);
    const matchPctOk = j.matchPct >= minMatch;
    const matchSrc = src === 'all' || j.source === src;
    return matchText && matchPctOk && matchSrc;
  });

  if (!filtered.length) {
    list.innerHTML = `<div class="card"><p class="muted">No matching jobs loaded yet. Click <strong>Fetch Live Jobs</strong> to pull current openings from Remotive and Arbeitnow.</p></div>`;
    return;
  }

  list.innerHTML = filtered.map(j => {
    const badgeClass = j.matchPct >= 75 ? 'match-high' : j.matchPct >= 60 ? 'match-mid' : 'match-low';
    const isSaved = state.savedJobIds.includes(j.id);
    return `
      <div class="card job-card">
        <div class="flex-between">
          <span class="match-badge ${badgeClass}">${j.matchPct}% Match</span>
          <span class="muted">${escapeHtml(j.source)}</span>
        </div>
        <h3 class="mt-1">${escapeHtml(j.title)}</h3>
        <p class="muted">${escapeHtml(j.company)} • ${escapeHtml(j.location)} • ${escapeHtml(j.workMode)}</p>
        <p class="mt-1" style="font-size:0.86rem;"><strong>Salary:</strong> ${escapeHtml(j.salary)}</p>
        <p class="muted" style="font-size:0.82rem;">Matched: ${j.matched.slice(0, 4).join(', ') || 'None yet'}</p>
        <div class="btn-row mt-1">
          <a href="${encodeURI(j.url)}" target="_blank" rel="noopener" class="btn btn-primary btn-sm">Apply Now</a>
          <button class="btn btn-outline btn-sm" onclick="toggleSaveJob('${j.id}')">${isSaved ? 'Unsave' : 'Save'}</button>
          <button class="btn btn-outline btn-sm" onclick="trackJob('${j.id}')">Track</button>
        </div>
      </div>`;
  }).join('');
}

function renderSavedJobs() {
  const el = document.getElementById('saved-jobs-list');
  const saved = state.jobs.filter(j => state.savedJobIds.includes(j.id));
  if (!saved.length) {
    el.innerHTML = `<div class="card"><p class="muted">You have not saved any jobs yet.</p></div>`;
    return;
  }
  el.innerHTML = saved.map(j => `
    <div class="card job-card">
      <h3>${escapeHtml(j.title)}</h3>
      <p class="muted">${escapeHtml(j.company)} • ${escapeHtml(j.location)} (${j.matchPct}% Match)</p>
      <div class="btn-row mt-1">
        <a href="${encodeURI(j.url)}" target="_blank" rel="noopener" class="btn btn-primary btn-sm">Apply Now</a>
        <button class="btn btn-outline btn-sm" onclick="toggleSaveJob('${j.id}')">Remove</button>
      </div>
    </div>`).join('');
}

window.toggleSaveJob = function (id) {
  if (state.savedJobIds.includes(id)) {
    state.savedJobIds = state.savedJobIds.filter(x => x !== id);
    showToast('Removed from Saved Jobs.');
  } else {
    state.savedJobIds.push(id);
    showToast('Saved job!');
  }
  saveState();
  renderJobs();
  renderSavedJobs();
};

window.trackJob = function (id) {
  const j = state.jobs.find(x => x.id === id);
  if (!j) return;
  if (state.applications.some(a => a.id === j.id)) {
    showToast('Already in Application Tracker.');
    return;
  }
  state.applications.push({
    id: j.id, title: j.title, company: j.company, source: j.source, matchPct: j.matchPct, status: 'Ready to Apply'
  });
  saveState();
  renderTracker();
  updateStats();
  showToast('Added to Application Tracker.');
};

function renderTracker() {
  const tbody = document.getElementById('tracker-tbody');
  if (!state.applications.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="muted">No applications tracked yet.</td></tr>`;
    return;
  }
  const statuses = ['Discovered', 'Saved', 'Ready to Apply', 'Submitted', 'Interview Scheduled', 'Rejected', 'Offer Received', 'Failed'];
  tbody.innerHTML = state.applications.map((a, idx) => `
    <tr>
      <td>${escapeHtml(a.title)}</td>
      <td>${escapeHtml(a.company)}</td>
      <td>${escapeHtml(a.source)}</td>
      <td>${a.matchPct}%</td>
      <td>
        <select onchange="updateAppStatus(${idx}, this.value)">
          ${statuses.map(s => `<option value="${s}" ${a.status === s ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
      </td>
      <td><button class="btn btn-danger btn-sm" onclick="removeApp(${idx})">Delete</button></td>
    </tr>`).join('');
}

window.updateAppStatus = function (idx, status) {
  state.applications[idx].status = status;
  saveState();
  showToast(`Status updated to ${status}.`);
};

window.removeApp = function (idx) {
  state.applications.splice(idx, 1);
  saveState();
  renderTracker();
  updateStats();
};

function renderSkillGap() {
  const existing = state.analysis?.techSkills || [];
  document.getElementById('sg-existing').innerHTML = existing.length
    ? existing.map(s => `<span class="tag">${escapeHtml(s)}</span>`).join('')
    : '<span class="muted">Upload a resume to detect your skills.</span>';

  const freq = {};
  state.jobs.forEach(j => (j.missing || []).forEach(sk => { freq[sk] = (freq[sk] || 0) + 1; }));
  const topMissing = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 12);

  document.getElementById('sg-missing').innerHTML = topMissing.length
    ? topMissing.map(([sk, count]) => `<span class="tag missing">${escapeHtml(sk)} (${count} jobs)</span>`).join('')
    : '<span class="muted">Fetch live jobs to identify missing high-demand skills.</span>';
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* ---------- Event Wiring ---------- */
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('year').textContent = new Date().getFullYear();
  applyTheme(state.theme);

  document.getElementById('theme-toggle').addEventListener('click', () => {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  });

  document.getElementById('nav-logo').addEventListener('click', (e) => { e.preventDefault(); showLanding(); });
  document.getElementById('btn-open-auth').addEventListener('click', openAuthModal);
  document.getElementById('btn-close-auth').addEventListener('click', closeAuthModal);
  document.getElementById('btn-go-dashboard').addEventListener('click', () => showDashboard('overview'));

  document.getElementById('hero-upload-btn').addEventListener('click', () => {
    if (!state.user) openAuthModal();
    else showDashboard('resume');
  });
  document.getElementById('hero-jobs-btn').addEventListener('click', () => {
    if (!state.user) openAuthModal();
    else { showDashboard('jobs'); if (!state.jobs.length) fetchLiveJobs(); }
  });

  document.getElementById('auth-toggle-mode').addEventListener('click', () => {
    isSignupMode = !isSignupMode;
    document.getElementById('auth-modal-title').textContent = isSignupMode ? 'Create Your Account' : 'Login to CareerPilot AI';
    document.getElementById('auth-toggle-mode').textContent = isSignupMode ? 'Already have an account? Login' : 'Need an account? Sign Up';
  });

  document.getElementById('auth-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('auth-name').value.trim() || 'Job Seeker';
    const email = document.getElementById('auth-email').value.trim();
    state.user = { name, email, location: '' };
    saveState();
    closeAuthModal();
    showDashboard('overview');
    showToast(`Welcome, ${name}!`);
  });

  document.getElementById('btn-logout').addEventListener('click', () => {
    showLanding();
    showToast('Logged out of dashboard view.');
  });

  document.querySelectorAll('.nav-item[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.querySelectorAll('[data-jump]').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.jump));
  });

  // Upload handlers
  const dropZone = document.getElementById('drop-zone');
  const fileInput = document.getElementById('resume-file-input');
  document.getElementById('btn-browse-resume').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => handleResumeFile(e.target.files[0]));
  dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('dragover'); });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault(); dropZone.classList.remove('dragover');
    handleResumeFile(e.dataTransfer.files[0]);
  });

  document.getElementById('btn-reanalyze').addEventListener('click', () => {
    if (state.resume.text) { runResumeAnalysis(state.resume.text); saveState(); renderAll(); showToast('Resume re-analyzed.'); }
  });
  document.getElementById('btn-delete-resume').addEventListener('click', () => {
    state.resume = { fileName: '', fileSize: 0, text: '', updatedText: '' };
    state.analysis = null; state.suggestions = [];
    saveState(); renderAll(); showToast('Resume deleted.');
  });

  // Suggestions bulk actions
  document.getElementById('btn-apply-all').addEventListener('click', () => {
    state.suggestions.forEach(s => s.status = 'accepted');
    rebuildUpdatedResume(); saveState(); renderSuggestions(); showToast('All suggestions accepted.');
  });
  document.getElementById('btn-keep-original').addEventListener('click', () => {
    state.suggestions.forEach(s => s.status = 'rejected');
    rebuildUpdatedResume(); saveState(); renderSuggestions(); showToast('Reverted to original resume.');
  });
  document.getElementById('btn-download-resume').addEventListener('click', () => {
    if (!state.resume.updatedText) return showToast('No resume to download.');
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Updated Resume</title></head><body style="font-family:sans-serif;max-width:800px;margin:2rem auto;white-space:pre-wrap;">${escapeHtml(state.resume.updatedText)}</body></html>`;
    const blob = new Blob([html], { type: 'text/html' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'CareerPilot-Updated-Resume.html'; a.click();
  });

  // Jobs
  document.getElementById('btn-fetch-jobs').addEventListener('click', fetchLiveJobs);
  ['job-search-input', 'job-min-match', 'job-source-select'].forEach(id => {
    document.getElementById(id).addEventListener('input', renderJobs);
  });

  // Auto Apply
  document.getElementById('auto-apply-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!document.getElementById('aa-consent').checked) {
      return showToast('Please check the consent box before enabling Auto Apply.');
    }
    state.autoApply = {
      status: 'Active (Assisted Queue)',
      roles: document.getElementById('aa-roles').value,
      location: document.getElementById('aa-location').value,
      minMatch: Number(document.getElementById('aa-min-match').value),
      maxDay: Number(document.getElementById('aa-max-day').value),
      excluded: document.getElementById('aa-excluded').value,
      workMode: document.getElementById('aa-workmode').value,
      consent: true
    };
    saveState();
    document.getElementById('aa-status-badge').textContent = state.autoApply.status;
    showToast('Auto Apply preferences saved.');
  });
  document.getElementById('btn-pause-aa').addEventListener('click', () => {
    state.autoApply.status = 'Paused'; saveState();
    document.getElementById('aa-status-badge').textContent = 'Paused'; showToast('Auto Apply paused.');
  });
  document.getElementById('btn-stop-aa').addEventListener('click', () => {
    state.autoApply.status = 'Disabled'; saveState();
    document.getElementById('aa-status-badge').textContent = 'Disabled'; showToast('Auto Apply stopped.');
  });

  // Manual Application Tracker Add
  document.getElementById('btn-add-manual-app').addEventListener('click', () => {
    const title = prompt('Job Title:');
    if (!title) return;
    const company = prompt('Company Name:') || 'Unknown';
    state.applications.push({ id: `manual-${Date.now()}`, title, company, source: 'Manual', matchPct: 0, status: 'Submitted' });
    saveState(); renderTracker(); updateStats(); showToast('Application added.');
  });

  // Cover Letter Generator
  document.getElementById('btn-generate-cl').addEventListener('click', () => {
    const company = document.getElementById('cl-company').value.trim() || '[Company Name]';
    const role = document.getElementById('cl-role').value.trim() || '[Job Title]';
    const name = state.user?.name || state.analysis?.candidateName || '[Your Name]';
    const skills = (state.analysis?.techSkills || []).slice(0, 6).join(', ') || '[your relevant skills]';
    document.getElementById('cl-output').value =
`Dear Hiring Team at ${company},

I am writing to express my interest in the ${role} position. After reviewing the job requirements, I am confident that my background aligns well with what your team is looking for.

Based on my resume, I bring hands-on experience with ${skills}. I focus on clear communication, reliable problem-solving, and continuous improvement to deliver measurable value in collaborative environments.

I would welcome the opportunity to discuss how my skills can support ${company}'s goals. Thank you for your time and consideration.

Sincerely,
${name}
${state.analysis?.email || state.user?.email || ''}`;
    showToast('Cover letter draft generated!');
  });
  document.getElementById('btn-copy-cl').addEventListener('click', () => {
    navigator.clipboard.writeText(document.getElementById('cl-output').value);
    showToast('Copied to clipboard.');
  });
  document.getElementById('btn-download-cl').addEventListener('click', () => {
    const blob = new Blob([document.getElementById('cl-output').value], { type: 'text/plain' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'Cover-Letter.txt'; a.click();
  });

  // Alerts & Profile & Contact
  document.getElementById('alerts-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.alerts = {
      email: document.getElementById('alert-email').value.trim(),
      freq: document.getElementById('alert-freq').value,
      jobs: document.getElementById('alert-jobs').checked,
      apps: document.getElementById('alert-apps').checked,
      resume: document.getElementById('alert-resume').checked
    };
    saveState(); showToast('Alert preferences saved.');
  });
  document.getElementById('profile-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.user = {
      name: document.getElementById('prof-name').value.trim(),
      email: document.getElementById('prof-email').value.trim(),
      location: document.getElementById('prof-location').value.trim()
    };
    saveState(); renderAll(); showToast('Profile updated.');
  });
  document.getElementById('contact-form').addEventListener('submit', (e) => {
    e.preventDefault(); e.target.reset(); showToast('Message received! We will respond shortly.');
  });

  // Delete all data
  document.getElementById('btn-delete-all-data').addEventListener('click', () => {
    if (confirm('Permanently delete your account, resume, and all saved data from this browser?')) {
      localStorage.removeItem(STORAGE_KEY);
      state = { ...defaultState };
      showLanding();
      showToast('All local data deleted.');
    }
  });
});
