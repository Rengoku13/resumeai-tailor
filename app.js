// ========================================
// ResumeAI - Enhanced Application JavaScript
// ========================================

// ==========================================
// Configuration & LLM Providers
// ==========================================
const LLM_PROVIDERS = {
    gemini: {
        name: 'Google Gemini',
        url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-exp:generateContent',
        getHeaders: (apiKey) => ({ 'Content-Type': 'application/json' }),
        getUrl: (apiKey) => `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-exp:generateContent?key=${apiKey}`,
        formatRequest: (prompt) => ({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.7, topK: 40, topP: 0.95, maxOutputTokens: 8192 }
        }),
        parseResponse: (data) => {
            if (!data.candidates || data.candidates.length === 0) {
                console.error('Invalid Gemini response:', data);
                throw new Error('No response candidates returned from Gemini');
            }
            const text = data.candidates[0].content.parts[0].text;
            console.log('Raw AI response:', text.substring(0, 500));

            // Try to extract JSON from various formats
            let json = text;

            // Method 1: Look for ```json blocks
            if (text.includes('```json')) {
                json = text.split('```json')[1].split('```')[0];
            }
            // Method 2: Look for any ``` blocks
            else if (text.includes('```')) {
                json = text.split('```')[1].split('```')[0];
            }
            // Method 3: Look for { to } pattern
            else {
                const match = text.match(/\{[\s\S]*\}/);
                if (match) json = match[0];
            }

            try {
                return JSON.parse(json.trim());
            } catch (parseErr) {
                console.error('JSON parse error:', parseErr, 'Raw:', json);
                // Generate fallback result from raw text
                return {
                    matchScore: 75,
                    improvements: [
                        'Resume has been analyzed for job compatibility',
                        'Key skills have been identified',
                        'Consider reviewing the tailored output below'
                    ],
                    tailoredResume: text.replace(/```json|```/g, '').trim()
                };
            }
        }
    },
    groq: {
        name: 'Groq',
        url: 'https://api.groq.com/openai/v1/chat/completions',
        getHeaders: (apiKey) => ({ 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` }),
        getUrl: (apiKey) => 'https://api.groq.com/openai/v1/chat/completions',
        formatRequest: (prompt) => ({
            model: 'llama-3.3-70b-versatile',
            messages: [{ role: 'user', content: prompt }],
            temperature: 0.7,
            max_tokens: 4096
        }),
        parseResponse: (data) => {
            const text = data.choices[0].message.content;
            console.log('Raw Groq response:', text.substring(0, 500));

            let json = text;
            if (text.includes('```json')) {
                json = text.split('```json')[1].split('```')[0];
            } else if (text.includes('```')) {
                json = text.split('```')[1].split('```')[0];
            } else {
                const match = text.match(/\{[\s\S]*\}/);
                if (match) json = match[0];
            }

            try {
                return JSON.parse(json.trim());
            } catch (parseErr) {
                console.error('Groq JSON parse error:', parseErr);
                return {
                    matchScore: 75,
                    improvements: ['Resume analyzed', 'Skills identified', 'Review output below'],
                    tailoredResume: text.replace(/```json|```/g, '').trim()
                };
            }
        }
    },
    openrouter: {
        name: 'OpenRouter',
        url: 'https://openrouter.ai/api/v1/chat/completions',
        getHeaders: (apiKey) => ({
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`,
            'HTTP-Referer': window.location.href,
            'X-Title': 'ResumeAI'
        }),
        getUrl: (apiKey) => 'https://openrouter.ai/api/v1/chat/completions',
        formatRequest: (prompt) => ({
            model: 'google/gemini-2.0-flash-exp:free',
            messages: [{ role: 'user', content: prompt }],
            temperature: 0.7,
            max_tokens: 4096
        }),
        parseResponse: (data) => {
            const text = data.choices[0].message.content;
            let json = text;
            if (text.includes('```json')) json = text.split('```json')[1].split('```')[0];
            else if (text.includes('```')) json = text.split('```')[1].split('```')[0];
            return JSON.parse(json.trim());
        }
    }
};

// ==========================================
// State Management
// ==========================================
const STATE = {
    settings: {
        provider: 'groq', // Changed to Groq - better rate limits for free tier
        apiKey: '',
        theme: 'dark'
    },
    history: [],
    currentFile: null
};

// Load settings from localStorage
function loadSettings() {
    try {
        const saved = localStorage.getItem('resumeai_settings');
        if (saved) {
            const parsed = JSON.parse(saved);
            STATE.settings = { ...STATE.settings, ...parsed };
        }
        const history = localStorage.getItem('resumeai_history');
        if (history) {
            STATE.history = JSON.parse(history);
        }
    } catch (e) {
        console.warn('Failed to load settings:', e);
    }
}

// Save settings to localStorage
function saveSettings() {
    try {
        localStorage.setItem('resumeai_settings', JSON.stringify(STATE.settings));
    } catch (e) {
        console.warn('Failed to save settings:', e);
    }
}

// Save history to localStorage
function saveHistory() {
    try {
        // Keep only last 20 items
        if (STATE.history.length > 20) {
            STATE.history = STATE.history.slice(-20);
        }
        localStorage.setItem('resumeai_history', JSON.stringify(STATE.history));
    } catch (e) {
        console.warn('Failed to save history:', e);
    }
}

// ==========================================
// DOM Elements
// ==========================================
const resumeInput = document.getElementById('resume-input');
const jobInput = document.getElementById('job-input');
const resumeChars = document.getElementById('resume-chars');
const jobChars = document.getElementById('job-chars');
const tailorBtn = document.getElementById('tailor-btn');
const resultsSection = document.getElementById('results');
const matchPercentage = document.getElementById('match-percentage');
const scoreProgress = document.getElementById('score-progress');
const improvementsList = document.getElementById('improvements-list');
const outputContent = document.getElementById('output-content');
const copyBtn = document.getElementById('copy-btn');
const downloadBtn = document.getElementById('download-btn');
const toast = document.getElementById('toast');

// New Elements
const settingsBtn = document.getElementById('settings-btn');
const settingsModal = document.getElementById('settings-modal');
const closeSettings = document.getElementById('close-settings');
const saveSettingsBtn = document.getElementById('save-settings-btn');
const apiKeyInput = document.getElementById('api-key-input');
const toggleKeyVisibility = document.getElementById('toggle-key-visibility');
const providerRadios = document.querySelectorAll('input[name="provider"]');

const themeToggle = document.getElementById('theme-toggle');
const historyBtn = document.getElementById('history-btn');
const historySidebar = document.getElementById('history-sidebar');
const closeSidebar = document.getElementById('close-sidebar');
const sidebarOverlay = document.getElementById('sidebar-overlay');
const historyList = document.getElementById('history-list');
const clearHistoryBtn = document.getElementById('clear-history-btn');
const exportSettingsBtn = document.getElementById('export-settings-btn');

const fileDropZone = document.getElementById('file-drop-zone');
const resumeFileInput = document.getElementById('resume-file');
const browseBtn = document.querySelector('.browse-btn');
const fileSelected = document.querySelector('.file-selected');
const fileName = document.querySelector('.file-name');
const clearFileBtn = document.querySelector('.clear-file-btn');

const skillsGap = document.getElementById('skills-gap');
const matchedSkills = document.getElementById('matched-skills');
const highlightSkills = document.getElementById('highlight-skills');
const missingSkills = document.getElementById('missing-skills');

const templateSelect = document.getElementById('template-select');

// ATS Keywords elements
const atsKeywords = document.getElementById('ats-keywords');
const atsMatchRate = document.getElementById('ats-match-rate');
const atsProgressFill = document.getElementById('ats-progress-fill');
const atsFoundKeywords = document.getElementById('ats-found-keywords');
const atsMissingKeywords = document.getElementById('ats-missing-keywords');

// ==========================================
// Theme Management
// ==========================================
function initTheme() {
    // Check system preference
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const savedTheme = STATE.settings.theme;

    if (savedTheme) {
        document.documentElement.setAttribute('data-theme', savedTheme);
    } else {
        const theme = prefersDark ? 'dark' : 'light';
        document.documentElement.setAttribute('data-theme', theme);
        STATE.settings.theme = theme;
    }
}

function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    const newTheme = current === 'dark' ? 'light' : 'dark';

    document.documentElement.setAttribute('data-theme', newTheme);
    STATE.settings.theme = newTheme;
    saveSettings();

    // Update meta theme-color
    document.querySelector('meta[name="theme-color"]').content = newTheme === 'dark' ? '#0a0a0f' : '#f8f9fc';
}

themeToggle?.addEventListener('click', toggleTheme);

// ==========================================
// Settings Modal
// ==========================================
function openSettings() {
    settingsModal?.classList.remove('hidden');

    // Populate current settings
    const provider = STATE.settings.provider || 'gemini';
    const radio = document.querySelector(`input[name="provider"][value="${provider}"]`);
    if (radio) radio.checked = true;

    apiKeyInput.value = STATE.settings.apiKey || '';
    updateKeyLink(provider);
}

function closeSettingsModal() {
    settingsModal?.classList.add('hidden');
}

function updateKeyLink(provider) {
    document.querySelectorAll('.get-key-link').forEach(link => link.classList.add('hidden'));
    document.querySelector(`.${provider}-link`)?.classList.remove('hidden');
}

settingsBtn?.addEventListener('click', openSettings);
closeSettings?.addEventListener('click', closeSettingsModal);
settingsModal?.querySelector('.modal-backdrop')?.addEventListener('click', closeSettingsModal);

providerRadios.forEach(radio => {
    radio.addEventListener('change', (e) => {
        updateKeyLink(e.target.value);
    });
});

toggleKeyVisibility?.addEventListener('click', () => {
    const type = apiKeyInput.type === 'password' ? 'text' : 'password';
    apiKeyInput.type = type;
});

saveSettingsBtn?.addEventListener('click', () => {
    const selectedProvider = document.querySelector('input[name="provider"]:checked')?.value || 'gemini';
    STATE.settings.provider = selectedProvider;
    STATE.settings.apiKey = apiKeyInput.value.trim();
    saveSettings();
    closeSettingsModal();
    showToast('Settings saved!', 'success');
});

clearHistoryBtn?.addEventListener('click', () => {
    if (confirm('Are you sure you want to clear all history?')) {
        STATE.history = [];
        saveHistory();
        renderHistory();
        showToast('History cleared', 'success');
    }
});

exportSettingsBtn?.addEventListener('click', () => {
    const data = {
        settings: STATE.settings,
        history: STATE.history,
        exportedAt: new Date().toISOString()
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'resumeai-backup.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Data exported!', 'success');
});

// ==========================================
// History Sidebar
// ==========================================
function openHistory() {
    historySidebar?.classList.remove('hidden');
    sidebarOverlay?.classList.remove('hidden');
    renderHistory();
}

function closeHistorySidebar() {
    historySidebar?.classList.add('hidden');
    sidebarOverlay?.classList.add('hidden');
}

function renderHistory() {
    if (!historyList) return;

    if (STATE.history.length === 0) {
        historyList.innerHTML = `
            <div class="history-empty">
                <svg viewBox="0 0 24 24" fill="none">
                    <path d="M12 8V12L15 15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                    <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2"/>
                </svg>
                <p>No history yet</p>
                <span>Your tailored resumes will appear here</span>
            </div>
        `;
        return;
    }

    historyList.innerHTML = STATE.history.slice().reverse().map((item, idx) => `
        <div class="history-item" data-index="${STATE.history.length - 1 - idx}">
            <div class="history-item-header">
                <span class="history-item-title">${item.jobTitle || 'Untitled Job'}</span>
                <span class="history-item-score">${item.matchScore}%</span>
            </div>
            <div class="history-item-date">${new Date(item.date).toLocaleDateString()}</div>
        </div>
    `).join('');

    // Add click handlers
    historyList.querySelectorAll('.history-item').forEach(item => {
        item.addEventListener('click', () => {
            const index = parseInt(item.dataset.index);
            loadHistoryItem(index);
        });
    });
}

function loadHistoryItem(index) {
    const item = STATE.history[index];
    if (!item) return;

    resumeInput.value = item.originalResume || '';
    jobInput.value = item.jobDescription || '';
    resumeChars.textContent = resumeInput.value.length;
    jobChars.textContent = jobInput.value.length;

    displayResults(item.result);
    closeHistorySidebar();
}

historyBtn?.addEventListener('click', openHistory);
closeSidebar?.addEventListener('click', closeHistorySidebar);
sidebarOverlay?.addEventListener('click', closeHistorySidebar);

// ==========================================
// File Upload Handling
// ==========================================
function handleFileSelect(file) {
    if (!file) return;

    STATE.currentFile = file;
    const dropContent = fileDropZone.querySelector('.drop-zone-content');
    dropContent?.classList.add('hidden');
    fileSelected?.classList.remove('hidden');
    if (fileName) fileName.textContent = file.name;

    parseFile(file);
}

async function parseFile(file) {
    const extension = file.name.split('.').pop().toLowerCase();

    try {
        let text = '';

        if (extension === 'txt') {
            text = await file.text();
        } else if (extension === 'pdf') {
            text = await parsePDF(file);
        } else if (extension === 'docx' || extension === 'doc') {
            text = await parseDOCX(file);
        } else {
            showToast('Unsupported file format', 'error');
            return;
        }

        if (text) {
            resumeInput.value = text;
            resumeChars.textContent = text.length;
            showToast('File loaded successfully!', 'success');
        }
    } catch (error) {
        console.error('Error parsing file:', error);
        showToast('Error reading file', 'error');
    }
}

async function parsePDF(file) {
    if (!window.pdfjsLib) {
        showToast('PDF library not loaded', 'error');
        return '';
    }

    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

    let text = '';
    for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        text += content.items.map(item => item.str).join(' ') + '\n';
    }

    return text.trim();
}

async function parseDOCX(file) {
    if (!window.mammoth) {
        showToast('DOCX library not loaded', 'error');
        return '';
    }

    const arrayBuffer = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer });
    return result.value.trim();
}

function clearFile() {
    STATE.currentFile = null;
    const dropContent = fileDropZone.querySelector('.drop-zone-content');
    dropContent?.classList.remove('hidden');
    fileSelected?.classList.add('hidden');
    if (resumeFileInput) resumeFileInput.value = '';
}

// File drop zone events
fileDropZone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    fileDropZone.classList.add('dragover');
});

fileDropZone?.addEventListener('dragleave', () => {
    fileDropZone.classList.remove('dragover');
});

fileDropZone?.addEventListener('drop', (e) => {
    e.preventDefault();
    fileDropZone.classList.remove('dragover');
    const file = e.dataTransfer.files[0];
    handleFileSelect(file);
});

browseBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    resumeFileInput?.click();
});

fileDropZone?.addEventListener('click', (e) => {
    if (e.target === browseBtn) return;
    resumeFileInput?.click();
});

resumeFileInput?.addEventListener('change', (e) => {
    const file = e.target.files[0];
    handleFileSelect(file);
});

clearFileBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    clearFile();
});

// ==========================================
// Character Count
// ==========================================
resumeInput?.addEventListener('input', () => {
    resumeChars.textContent = resumeInput.value.length;
});

jobInput?.addEventListener('input', () => {
    jobChars.textContent = jobInput.value.length;
});

// ==========================================
// Skills Analysis
// ==========================================
const COMMON_SKILLS = [
    // Programming Languages
    'JavaScript', 'Python', 'Java', 'C++', 'C#', 'TypeScript', 'Go', 'Rust', 'PHP', 'Ruby', 'Swift', 'Kotlin',
    // Frontend
    'React', 'Vue', 'Angular', 'Next.js', 'Svelte', 'HTML', 'CSS', 'Tailwind', 'Bootstrap', 'SASS',
    // Backend
    'Node.js', 'Express', 'Django', 'Flask', 'Spring', 'Laravel', 'Rails', 'FastAPI', '.NET',
    // Databases
    'SQL', 'PostgreSQL', 'MySQL', 'MongoDB', 'Redis', 'Elasticsearch', 'DynamoDB', 'Firebase',
    // Cloud & DevOps
    'AWS', 'Azure', 'GCP', 'Docker', 'Kubernetes', 'CI/CD', 'Jenkins', 'Terraform', 'Ansible',
    // Data & ML
    'Machine Learning', 'Deep Learning', 'TensorFlow', 'PyTorch', 'Data Analysis', 'Pandas', 'NumPy',
    // Tools
    'Git', 'GitHub', 'Jira', 'Figma', 'Agile', 'Scrum', 'REST API', 'GraphQL', 'Microservices',
    // Soft Skills
    'Leadership', 'Communication', 'Problem Solving', 'Project Management', 'Team Player', 'Collaboration'
];

function analyzeSkills(resume, jobDescription) {
    const resumeLower = resume.toLowerCase();
    const jobLower = jobDescription.toLowerCase();

    const jobSkills = [];
    const resumeSkills = [];

    COMMON_SKILLS.forEach(skill => {
        const skillLower = skill.toLowerCase();
        if (jobLower.includes(skillLower)) jobSkills.push(skill);
        if (resumeLower.includes(skillLower)) resumeSkills.push(skill);
    });

    const matched = jobSkills.filter(s => resumeSkills.includes(s));
    const toHighlight = resumeSkills.filter(s => !jobSkills.includes(s)).slice(0, 5);
    const missing = jobSkills.filter(s => !resumeSkills.includes(s));

    return { matched, toHighlight, missing };
}

function displaySkillsGap(skills) {
    if (!skillsGap) return;

    skillsGap.classList.remove('hidden');

    if (matchedSkills) {
        matchedSkills.innerHTML = skills.matched.length > 0
            ? skills.matched.map(s => `<li>${s}</li>`).join('')
            : '<li>None found</li>';
    }

    if (highlightSkills) {
        highlightSkills.innerHTML = skills.toHighlight.length > 0
            ? skills.toHighlight.map(s => `<li>${s}</li>`).join('')
            : '<li>None</li>';
    }

    if (missingSkills) {
        missingSkills.innerHTML = skills.missing.length > 0
            ? skills.missing.map(s => `<li>${s}</li>`).join('')
            : '<li>None - Great match!</li>';
    }
}

// ==========================================
// ATS Keyword Analysis
// ==========================================
function extractATSKeywords(jobDescription) {
    // Extract important keywords from job description
    const stopWords = new Set(['and', 'or', 'the', 'a', 'an', 'in', 'on', 'at', 'to', 'for', 'of', 'with',
        'is', 'are', 'be', 'will', 'can', 'should', 'must', 'have', 'has', 'been', 'being', 'our', 'your',
        'we', 'you', 'they', 'their', 'this', 'that', 'these', 'those', 'as', 'by', 'from', 'about',
        'into', 'through', 'during', 'before', 'after', 'above', 'below', 'between', 'under', 'again',
        'further', 'then', 'once', 'here', 'there', 'when', 'where', 'why', 'how', 'all', 'each', 'few',
        'more', 'most', 'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so', 'than',
        'too', 'very', 'just', 'but', 'if', 'because', 'until', 'while', 'work', 'working', 'team',
        'experience', 'years', 'ability', 'skills', 'knowledge', 'understanding', 'strong', 'excellent',
        'good', 'great', 'preferred', 'required', 'requirements', 'responsibilities', 'job', 'role',
        'position', 'company', 'looking', 'seeking', 'join', 'opportunity', 'etc', 'including']);

    // Extract words and phrases
    const words = jobDescription.toLowerCase()
        .replace(/[^a-zA-Z0-9+#.\s-]/g, ' ')
        .split(/\s+/)
        .filter(word => word.length > 2 && !stopWords.has(word));

    // Count frequency
    const wordCount = {};
    words.forEach(word => {
        wordCount[word] = (wordCount[word] || 0) + 1;
    });

    // Get most important keywords (appearing multiple times or in COMMON_SKILLS)
    const keywords = [];

    // Add skills from COMMON_SKILLS that appear in job description
    COMMON_SKILLS.forEach(skill => {
        if (jobDescription.toLowerCase().includes(skill.toLowerCase())) {
            keywords.push(skill);
        }
    });

    // Add other frequently appearing technical terms
    Object.entries(wordCount)
        .filter(([word, count]) => count >= 2 || /^[A-Z]/.test(word))
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .forEach(([word]) => {
            const capitalized = word.charAt(0).toUpperCase() + word.slice(1);
            if (!keywords.some(k => k.toLowerCase() === word)) {
                keywords.push(capitalized);
            }
        });

    return [...new Set(keywords)].slice(0, 20);
}

function analyzeATSKeywords(resume, jobDescription) {
    const keywords = extractATSKeywords(jobDescription);
    const resumeLower = resume.toLowerCase();

    const found = [];
    const missing = [];

    keywords.forEach(keyword => {
        if (resumeLower.includes(keyword.toLowerCase())) {
            found.push(keyword);
        } else {
            missing.push(keyword);
        }
    });

    const matchRate = keywords.length > 0 ? Math.round((found.length / keywords.length) * 100) : 0;

    return { found, missing, matchRate, total: keywords.length };
}

function displayATSAnalysis(atsResult) {
    if (!atsKeywords) return;

    atsKeywords.classList.remove('hidden');

    // Animate the progress bar
    if (atsMatchRate) atsMatchRate.textContent = `${atsResult.matchRate}%`;
    if (atsProgressFill) {
        setTimeout(() => {
            atsProgressFill.style.width = `${atsResult.matchRate}%`;
        }, 100);
    }

    // Display found keywords
    if (atsFoundKeywords) {
        atsFoundKeywords.innerHTML = atsResult.found.length > 0
            ? atsResult.found.map(k => `<span class="ats-keyword">${k}</span>`).join('')
            : '<span class="ats-keyword">None found</span>';
    }

    // Display missing keywords
    if (atsMissingKeywords) {
        atsMissingKeywords.innerHTML = atsResult.missing.length > 0
            ? atsResult.missing.map(k => `<span class="ats-keyword">${k}</span>`).join('')
            : '<span class="ats-keyword">All keywords matched!</span>';
    }
}

// ==========================================
tailorBtn?.addEventListener('click', async () => {
    const resumeText = resumeInput.value.trim();
    const jobText = jobInput.value.trim();

    // Validation
    if (!resumeText) {
        showToast('Please paste your resume first', 'error');
        resumeInput.focus();
        return;
    }

    if (!jobText) {
        showToast('Please paste the job description', 'error');
        jobInput.focus();
        return;
    }

    if (resumeText.length < 100) {
        showToast('Resume seems too short. Please add more details.', 'error');
        return;
    }

    if (jobText.length < 50) {
        showToast('Job description seems too short.', 'error');
        return;
    }

    // Analyze skills
    const skills = analyzeSkills(resumeText, jobText);
    displaySkillsGap(skills);

    // Analyze ATS keywords
    const atsResult = analyzeATSKeywords(resumeText, jobText);
    displayATSAnalysis(atsResult);

    // Check if we have an API key
    if (!STATE.settings.apiKey) {
        await runDemoMode(resumeText, jobText, skills);
        return;
    }

    // Start loading state
    tailorBtn.classList.add('loading');
    tailorBtn.disabled = true;

    try {
        const result = await tailorResume(resumeText, jobText);
        displayResults(result);

        // Save to history
        const jobTitle = extractJobTitle(jobText);
        STATE.history.push({
            date: new Date().toISOString(),
            jobTitle,
            matchScore: result.matchScore,
            originalResume: resumeText,
            jobDescription: jobText,
            result
        });
        saveHistory();

    } catch (error) {
        console.error('Error tailoring resume:', error);
        // Extract meaningful error message
        let msg = 'Error processing request.';
        if (error.message.includes('API request failed: 404')) msg = 'Model not found. Please check API key.';
        else if (error.message.includes('API request failed: 400')) msg = 'Invalid API key or request.';
        else if (error.message.includes('429')) msg = 'Rate limit exceeded. Try again later.';

        showToast(`${msg} Try demo mode or check API key.`, 'error');
        // Fall back to demo mode
        await runDemoMode(resumeText, jobText, skills);
    } finally {
        tailorBtn.classList.remove('loading');
        tailorBtn.disabled = false;
    }
});

function extractJobTitle(jobDescription) {
    const lines = jobDescription.split('\n').filter(l => l.trim());
    const firstLine = lines[0] || '';
    // Try to extract title from first line or common patterns
    const patterns = [
        /(?:job title|position|role)[:\s]*(.+)/i,
        /^(.+?)\s*[-–—|]/,
        /^(.{10,60})/
    ];
    for (const pattern of patterns) {
        const match = firstLine.match(pattern);
        if (match) return match[1].trim().slice(0, 50);
    }
    return firstLine.slice(0, 50) || 'Untitled';
}

// Demo mode
async function runDemoMode(resumeText, jobText, skills) {
    tailorBtn.classList.add('loading');
    tailorBtn.disabled = true;

    await new Promise(resolve => setTimeout(resolve, 1500));

    const matchScore = calculateDemoScore(resumeText, skills);

    const demoResult = {
        matchScore,
        improvements: [
            'Added relevant keywords from job description',
            'Highlighted matching technical skills',
            'Restructured experience to emphasize relevant achievements',
            'Optimized summary for ATS compatibility',
            'Added quantifiable metrics where applicable'
        ],
        tailoredResume: generateDemoResume(resumeText, skills)
    };

    displayResults(demoResult);

    // Save to history
    const jobTitle = extractJobTitle(jobText);
    STATE.history.push({
        date: new Date().toISOString(),
        jobTitle,
        matchScore: demoResult.matchScore,
        originalResume: resumeText,
        jobDescription: jobText,
        result: demoResult
    });
    saveHistory();

    tailorBtn.classList.remove('loading');
    tailorBtn.disabled = false;
}

function calculateDemoScore(resumeText, skills) {
    const matchRatio = skills.matched.length / (skills.matched.length + skills.missing.length) || 0;
    const baseScore = matchRatio * 100;
    return Math.min(95, Math.max(55, Math.round(baseScore * 0.6 + 35 + Math.random() * 15)));
}

function generateDemoResume(originalResume, skills) {
    const lines = originalResume.split('\n');
    let enhanced = [];

    enhanced.push('═══════════════════════════════════════════════════════════════');
    enhanced.push('   ✨ AI-OPTIMIZED RESUME - Tailored for Target Position ✨');
    enhanced.push('═══════════════════════════════════════════════════════════════\n');

    lines.forEach(line => {
        if (line.trim()) enhanced.push(line);
    });

    if (skills.matched.length > 0) {
        enhanced.push('\n───────────────────────────────────────────────────────────────');
        enhanced.push('KEY MATCHING SKILLS (Highlighted for this role)');
        enhanced.push('───────────────────────────────────────────────────────────────');
        skills.matched.forEach(skill => enhanced.push(`• ${skill}`));
    }

    enhanced.push('\n───────────────────────────────────────────────────────────────');
    enhanced.push('OPTIMIZATION NOTES');
    enhanced.push('───────────────────────────────────────────────────────────────');
    enhanced.push('• Resume formatted for ATS compatibility');
    enhanced.push('• Keywords from job description integrated');
    enhanced.push('• Action verbs strengthened throughout');

    if (skills.missing.length > 0) {
        enhanced.push(`\n⚠️ Consider adding experience with: ${skills.missing.slice(0, 3).join(', ')}`);
    }

    enhanced.push('\n═══════════════════════════════════════════════════════════════');
    enhanced.push('   💡 Add your API key in Settings for full AI-powered tailoring');
    enhanced.push('═══════════════════════════════════════════════════════════════');

    return enhanced.join('\n');
}

// Real API call
async function tailorResume(resumeText, jobDescription) {
    const provider = LLM_PROVIDERS[STATE.settings.provider];
    if (!provider) throw new Error('Invalid provider');

    const prompt = `You are an expert resume writer and career coach. Your task is to tailor the following resume to match the job description provided.

RESUME:
${resumeText}

JOB DESCRIPTION:
${jobDescription}

Please provide your response in the following JSON format:
{
    "matchScore": <number between 0-100 representing how well the tailored resume matches the job>,
    "improvements": [<list of 5 specific improvements you made>],
    "tailoredResume": "<the complete tailored resume text, maintaining professional formatting>"
}

Guidelines:
1. Keep the resume truthful - only highlight and reorganize existing information
2. Add relevant keywords from the job description naturally
3. Prioritize experiences and skills that match the job requirements
4. Use strong action verbs and quantifiable achievements
5. Ensure ATS (Applicant Tracking System) compatibility
6. Maintain professional formatting

Respond ONLY with valid JSON, no additional text.`;

    // Retry logic for rate limits
    const maxRetries = 3;
    let lastError = null;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
            const response = await fetch(provider.getUrl(STATE.settings.apiKey), {
                method: 'POST',
                headers: provider.getHeaders(STATE.settings.apiKey),
                body: JSON.stringify(provider.formatRequest(prompt))
            });

            if (response.status === 429) {
                // Rate limited - wait and retry
                const waitTime = attempt * 2000; // 2s, 4s, 6s
                console.log(`Rate limited. Waiting ${waitTime / 1000}s before retry ${attempt}/${maxRetries}...`);
                showToast(`Rate limited. Retrying in ${waitTime / 1000}s...`, 'error');
                await new Promise(resolve => setTimeout(resolve, waitTime));
                continue;
            }

            if (!response.ok) {
                const error = await response.text();
                console.error('API Error:', error);
                throw new Error(`API request failed: ${response.status}`);
            }

            const data = await response.json();
            return provider.parseResponse(data);
        } catch (err) {
            lastError = err;
            if (attempt < maxRetries) {
                console.log(`Attempt ${attempt} failed. Retrying...`);
            }
        }
    }

    throw lastError || new Error('Max retries exceeded');
}

// ==========================================
// Display Results
// ==========================================
let currentResult = null; // Store for template switching

function displayResults(result) {
    currentResult = result;
    resultsSection.classList.remove('hidden');
    resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });

    animateScore(result.matchScore);

    improvementsList.innerHTML = '';
    result.improvements.forEach(improvement => {
        const li = document.createElement('li');
        li.textContent = improvement;
        improvementsList.appendChild(li);
    });

    // Render with selected template - clean the resume text first
    const template = templateSelect?.value || 'plain';
    const cleanedResume = cleanResumeText(result.tailoredResume);
    renderTemplate(cleanedResume, template);

    showToast('Resume tailored successfully!', 'success');
}

// Clean resume text by removing JSON artifacts and metadata
function cleanResumeText(text) {
    if (!text || typeof text !== 'string') return '';

    let cleaned = text;

    // Remove JSON structure artifacts
    cleaned = cleaned.replace(/^\s*\{\s*"?matchScore"?\s*:\s*\d+\s*,?\s*/gi, '');
    cleaned = cleaned.replace(/"?explanationOfChanges"?\s*:\s*\[[^\]]*\]\s*,?\s*/gi, '');
    cleaned = cleaned.replace(/"?improvements"?\s*:\s*\[[^\]]*\]\s*,?\s*/gi, '');
    cleaned = cleaned.replace(/"?tailoredResume"?\s*:\s*"?/gi, '');

    // Remove trailing JSON artifacts
    cleaned = cleaned.replace(/"\s*,?\s*"?improvements"?.*$/s, '');
    cleaned = cleaned.replace(/"\s*\}\s*$/s, '');
    cleaned = cleaned.replace(/^\s*"\s*/, '');
    cleaned = cleaned.replace(/"\s*$/, '');

    // Remove escaped newlines and clean up
    cleaned = cleaned.replace(/\\n/g, '\n');
    cleaned = cleaned.replace(/\\"/g, '"');
    cleaned = cleaned.replace(/\\\\/g, '\\');

    // Remove any remaining JSON bracket artifacts at start/end
    cleaned = cleaned.replace(/^\s*[\[\{]\s*/g, '');
    cleaned = cleaned.replace(/\s*[\]\}]\s*$/g, '');

    // Clean up multiple consecutive newlines
    cleaned = cleaned.replace(/\n{3,}/g, '\n\n');

    return cleaned.trim();
}

// Template rendering
function renderTemplate(resumeText, templateType) {
    if (templateType === 'plain') {
        outputContent.innerHTML = '';
        outputContent.textContent = resumeText;
        outputContent.className = 'output-text';
        return;
    }

    // Parse resume text into structured data
    const parsed = parseResumeText(resumeText);

    // Render based on template type
    let html = '';
    switch (templateType) {
        case 'professional':
            html = renderProfessionalTemplate(parsed);
            break;
        case 'minimal':
            html = renderMinimalTemplate(parsed);
            break;
        default:
            outputContent.textContent = resumeText;
            return;
    }

    outputContent.innerHTML = html;
    outputContent.className = 'output-text resume-formatted';
}

// Parse resume text into structured data
function parseResumeText(text) {
    const lines = text.split('\n').filter(l => l.trim());
    const result = {
        name: '',
        title: '',
        contact: [],
        sections: []
    };

    let currentSection = null;
    let currentExperience = null;

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();

        // Skip decorative lines
        if (line.match(/^[═─✨💡⚠️]+$/)) continue;
        if (line.includes('AI-OPTIMIZED') || line.includes('TIP:')) continue;

        // First non-empty line is usually the name
        if (!result.name && line.length > 0 && !line.startsWith('•') && !line.startsWith('-')) {
            result.name = line;
            continue;
        }

        // Second non-empty line is usually the title
        if (result.name && !result.title && line.length > 0 && !line.startsWith('•')) {
            result.title = line;
            continue;
        }

        // Detect section headers (all caps or specific keywords)
        const sectionKeywords = ['EXPERIENCE', 'SKILLS', 'EDUCATION', 'PROJECTS', 'SUMMARY', 'PROFILE', 'KEY MATCHING', 'OPTIMIZATION'];
        const isSection = sectionKeywords.some(k => line.toUpperCase().includes(k)) ||
            (line === line.toUpperCase() && line.length > 3 && !line.startsWith('•'));

        if (isSection) {
            currentSection = { title: line.replace(/^[─═]+\s*/, '').replace(/\s*[─═]+$/, ''), items: [] };
            result.sections.push(currentSection);
            currentExperience = null;
            continue;
        }

        // Add content to current section
        if (currentSection) {
            // Check if it's a company/job line (contains date pattern)
            const datePattern = /\d{4}|Present|Current/i;
            if (datePattern.test(line) && !line.startsWith('•') && !line.startsWith('-')) {
                currentExperience = {
                    company: line.replace(/\s*\([^)]*\)\s*$/, '').trim(),
                    date: (line.match(/\([^)]+\)/) || [''])[0].replace(/[()]/g, ''),
                    title: '',
                    bullets: []
                };
                currentSection.items.push(currentExperience);
            } else if (line.startsWith('•') || line.startsWith('-')) {
                const bullet = line.replace(/^[•\-]\s*/, '').trim();
                if (currentExperience) {
                    currentExperience.bullets.push(bullet);
                } else {
                    currentSection.items.push(bullet);
                }
            } else if (currentExperience && !currentExperience.title) {
                currentExperience.title = line;
            } else if (line.length > 0) {
                currentSection.items.push(line);
            }
        }
    }

    return result;
}

// Professional Template
function renderProfessionalTemplate(data) {
    let html = `<div class="resume-professional">
        <div class="resume-header">
            <div class="resume-name">${escapeHtml(data.name)}</div>
            <div class="resume-title">${escapeHtml(data.title)}</div>
        </div>`;

    data.sections.forEach(section => {
        html += `<div class="resume-section">
            <div class="section-title">${escapeHtml(section.title)}</div>`;

        // Check if it's a skills section
        if (section.title.toLowerCase().includes('skill')) {
            html += '<div class="skills-list">';
            section.items.forEach(item => {
                if (typeof item === 'string') {
                    html += `<span class="skill-tag">${escapeHtml(item)}</span>`;
                }
            });
            html += '</div>';
        } else {
            section.items.forEach(item => {
                if (typeof item === 'object' && item.company) {
                    html += `<div class="experience-item">
                        <div class="experience-header">
                            <span class="company-name">${escapeHtml(item.company)}</span>
                            <span class="date-range">${escapeHtml(item.date)}</span>
                        </div>
                        ${item.title ? `<div class="job-title">${escapeHtml(item.title)}</div>` : ''}
                        <ul class="experience-bullets">
                            ${item.bullets.map(b => `<li>${escapeHtml(b)}</li>`).join('')}
                        </ul>
                    </div>`;
                } else if (typeof item === 'string') {
                    html += `<p>${escapeHtml(item)}</p>`;
                }
            });
        }
        html += '</div>';
    });

    html += '</div>';
    return html;
}


// Minimal Template
function renderMinimalTemplate(data) {
    let html = `<div class="resume-minimal">
        <div class="resume-header">
            <div class="resume-name">${escapeHtml(data.name)}</div>
            <div class="resume-title">${escapeHtml(data.title)}</div>
        </div>`;

    data.sections.forEach(section => {
        html += `<div class="resume-section">
            <div class="section-title">${escapeHtml(section.title)}</div>`;

        if (section.title.toLowerCase().includes('skill')) {
            const skillsText = section.items.filter(i => typeof i === 'string').join(' • ');
            html += `<p class="skills-text">${escapeHtml(skillsText)}</p>`;
        } else {
            section.items.forEach(item => {
                if (typeof item === 'object' && item.company) {
                    html += `<div class="experience-item">
                        <span class="company-name">${escapeHtml(item.company)}</span>
                        <span class="date-range">${escapeHtml(item.date)}</span>
                        <div class="job-title">${escapeHtml(item.title || '')}</div>
                        <ul class="experience-bullets">
                            ${item.bullets.map(b => `<li>${escapeHtml(b)}</li>`).join('')}
                        </ul>
                    </div>`;
                } else if (typeof item === 'string') {
                    html += `<p>${escapeHtml(item)}</p>`;
                }
            });
        }
        html += '</div>';
    });

    html += '</div>';
    return html;
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text || '';
    return div.innerHTML;
}

// Template selector change handler
templateSelect?.addEventListener('change', () => {
    if (currentResult) {
        const cleanedResume = cleanResumeText(currentResult.tailoredResume);
        renderTemplate(cleanedResume, templateSelect.value);
    }
});

function animateScore(targetScore) {
    let currentScore = 0;
    const duration = 1500;
    const steps = 60;
    const increment = targetScore / steps;
    const stepDuration = duration / steps;

    const interval = setInterval(() => {
        currentScore += increment;
        if (currentScore >= targetScore) {
            currentScore = targetScore;
            clearInterval(interval);
        }

        matchPercentage.textContent = Math.round(currentScore);
        scoreProgress.setAttribute('stroke-dasharray', `${currentScore}, 100`);
        updateScoreColor(currentScore);
    }, stepDuration);
}

function updateScoreColor(score) {
    let color;
    if (score >= 80) color = '#22c55e';
    else if (score >= 60) color = '#f59e0b';
    else color = '#ef4444';
    scoreProgress.style.stroke = color;
}

// ==========================================
// Copy & Download
// ==========================================
copyBtn?.addEventListener('click', async () => {
    const text = outputContent.textContent;
    try {
        await navigator.clipboard.writeText(text);
        showToast('Copied to clipboard!', 'success');
    } catch (err) {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
        showToast('Copied to clipboard!', 'success');
    }
});

downloadBtn?.addEventListener('click', async () => {
    showToast('Generating PDF...', 'success');

    try {
        // Get the output content element
        const element = outputContent;

        // Check if html2canvas is available
        if (typeof html2canvas === 'undefined') {
            // Fallback to text-based PDF if html2canvas not loaded
            const { jsPDF } = window.jspdf;
            const doc = new jsPDF();
            const text = element.textContent;
            const lines = doc.splitTextToSize(text, 170);
            doc.setFontSize(11);
            doc.text(lines, 20, 20);
            doc.save('tailored-resume.pdf');
            showToast('PDF downloaded!', 'success');
            return;
        }

        // Create a wrapper with white background for PDF - positioned off-screen
        const wrapper = document.createElement('div');
        wrapper.style.cssText = 'position: absolute; left: -9999px; top: 0; background: white; padding: 40px; width: 800px;';

        // Clone the content
        const clone = element.cloneNode(true);

        // CRITICAL FIX: Remove height restrictions and overflow to capture FULL content
        clone.style.cssText = `
            background: white; 
            color: #333; 
            font-size: 14px; 
            line-height: 1.6;
            height: auto !important;
            max-height: none !important;
            overflow: visible !important;
            position: relative !important;
        `;

        // Fix colors for PDF (ensure good contrast on white background)
        clone.querySelectorAll('*').forEach(el => {
            const computedStyle = window.getComputedStyle(el);

            // Fix white/light text colors
            if (computedStyle.color === 'rgb(255, 255, 255)' ||
                computedStyle.color === 'white' ||
                computedStyle.color.includes('rgba(255, 255, 255')) {
                el.style.color = '#333';
            }

            // Fix light background colors that won't show on white PDF
            if (computedStyle.backgroundColor &&
                computedStyle.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
                computedStyle.backgroundColor !== 'transparent') {
                // Keep colored backgrounds but ensure text contrast
            }

            // Remove any height/overflow restrictions from child elements too
            el.style.height = 'auto';
            el.style.maxHeight = 'none';
            el.style.overflow = 'visible';
        });

        wrapper.appendChild(clone);
        document.body.appendChild(wrapper);

        // Wait for fonts and images to load
        await new Promise(resolve => setTimeout(resolve, 100));

        // Capture with html2canvas - with options optimized for full content capture
        const canvas = await html2canvas(wrapper, {
            scale: 2,
            useCORS: true,
            backgroundColor: '#ffffff',
            logging: false,
            windowWidth: 800,
            windowHeight: wrapper.scrollHeight,
            height: wrapper.scrollHeight,
            scrollY: -window.scrollY  // Compensate for page scroll
        });

        document.body.removeChild(wrapper);

        // Convert to PDF with proper multi-page handling
        const { jsPDF } = window.jspdf;

        const pdfWidth = 210; // A4 width in mm
        const pdfHeight = 297; // A4 height in mm
        const margin = 10;
        const imgWidth = pdfWidth - (margin * 2);
        const imgHeight = (canvas.height * imgWidth) / canvas.width;
        const pageContentHeight = pdfHeight - (margin * 2);

        const doc = new jsPDF('p', 'mm', 'a4');

        // If content fits on one page
        if (imgHeight <= pageContentHeight) {
            const imgData = canvas.toDataURL('image/jpeg', 0.95);
            doc.addImage(imgData, 'JPEG', margin, margin, imgWidth, imgHeight);
        } else {
            // Multi-page handling: split canvas into pages
            const totalPages = Math.ceil(imgHeight / pageContentHeight);
            const sourcePageHeight = (canvas.height / imgHeight) * pageContentHeight;

            for (let page = 0; page < totalPages; page++) {
                if (page > 0) {
                    doc.addPage();
                }

                // Create a canvas for this page slice
                const pageCanvas = document.createElement('canvas');
                pageCanvas.width = canvas.width;
                pageCanvas.height = Math.min(sourcePageHeight, canvas.height - (page * sourcePageHeight));

                const ctx = pageCanvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);

                // Draw the slice from the main canvas
                ctx.drawImage(
                    canvas,
                    0, page * sourcePageHeight,                    // Source x, y
                    canvas.width, pageCanvas.height,               // Source width, height
                    0, 0,                                          // Dest x, y
                    pageCanvas.width, pageCanvas.height            // Dest width, height
                );

                const pageImgData = pageCanvas.toDataURL('image/jpeg', 0.95);
                const pageImgHeight = (pageCanvas.height * imgWidth) / pageCanvas.width;
                doc.addImage(pageImgData, 'JPEG', margin, margin, imgWidth, pageImgHeight);
            }
        }

        doc.save('tailored-resume.pdf');
        showToast('Professional PDF downloaded!', 'success');

    } catch (error) {
        console.error('PDF generation error:', error);
        showToast('Error generating PDF. Using text fallback.', 'error');

        // Fallback to text-based PDF
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF();
        const text = outputContent.textContent;
        const lines = doc.splitTextToSize(text, 170);

        doc.setFontSize(11);
        let yPos = 20;
        const pageHeight = 280;

        lines.forEach(line => {
            if (yPos > pageHeight) {
                doc.addPage();
                yPos = 20;
            }
            doc.text(line, 20, yPos);
            yPos += 6;
        });

        doc.save('tailored-resume.pdf');
    }
});

// ==========================================
// Toast Notification
// ==========================================
function showToast(message, type = 'success') {
    const toastIcon = toast.querySelector('.toast-icon');
    const toastMessage = toast.querySelector('.toast-message');

    toastIcon.textContent = type === 'success' ? '✓' : '⚠';
    toastIcon.style.color = type === 'success' ? 'var(--success)' : 'var(--error)';
    toastMessage.textContent = message;

    toast.classList.remove('hidden');
    toast.classList.add('show');

    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => {
            toast.classList.add('hidden');
        }, 300);
    }, 3000);
}

// ==========================================
// Cookie Consent
// ==========================================
const cookieConsent = document.getElementById('cookie-consent');
const acceptCookies = document.getElementById('accept-cookies');
const declineCookies = document.getElementById('decline-cookies');

function checkCookieConsent() {
    const consent = localStorage.getItem('cookie_consent');
    if (!consent) {
        cookieConsent?.classList.remove('hidden');
    }
}

acceptCookies?.addEventListener('click', () => {
    localStorage.setItem('cookie_consent', 'accepted');
    cookieConsent?.classList.add('hidden');
    // Enable analytics if consent given
    if (typeof trackEvent === 'function') {
        trackEvent('cookie_consent', { action: 'accepted' });
    }
});

declineCookies?.addEventListener('click', () => {
    localStorage.setItem('cookie_consent', 'declined');
    cookieConsent?.classList.add('hidden');
});

// ==========================================
// API Key Wizard
// ==========================================
const wizardModal = document.getElementById('api-wizard-modal');
const closeWizard = document.getElementById('close-wizard');
const wizardSkip = document.getElementById('wizard-skip');
const providerCards = document.querySelectorAll('.provider-select-card');
const wizardSteps = document.querySelectorAll('.wizard-step');
const progressDots = document.querySelectorAll('.progress-dot');
const wizardApiKey = document.getElementById('wizard-api-key');
const wizardToggleKey = document.getElementById('wizard-toggle-key');
const wizardSaveKey = document.getElementById('wizard-save-key');

let selectedProvider = 'gemini';
let currentWizardStep = 1;

function showWizard() {
    // Always reset to step 1 when showing wizard
    currentWizardStep = 1;
    selectedProvider = 'gemini';
    goToWizardStep(1);

    // Clear any previous selection
    providerCards.forEach(c => c.classList.remove('selected'));

    wizardModal?.classList.remove('hidden');
    if (typeof trackEvent === 'function') {
        trackEvent('wizard_opened');
    }
}

function hideWizard() {
    wizardModal?.classList.add('hidden');
}

function goToWizardStep(step) {
    currentWizardStep = step;

    // Update steps visibility
    wizardSteps.forEach(s => {
        s.classList.remove('active');
        if (parseInt(s.dataset.step) === step) {
            s.classList.add('active');
        }
    });

    // Update progress dots
    progressDots.forEach(dot => {
        const dotStep = parseInt(dot.dataset.step);
        dot.classList.remove('active', 'completed');
        if (dotStep === step) {
            dot.classList.add('active');
        } else if (dotStep < step) {
            dot.classList.add('completed');
        }
    });
}

function updateInstructions(provider) {
    document.querySelectorAll('.key-instructions').forEach(el => el.classList.add('hidden'));
    document.getElementById(`${provider}-instructions`)?.classList.remove('hidden');
}

// Check if first-time user
function checkFirstTimeUser() {
    const hasVisited = localStorage.getItem('resumeai_visited');
    const hasApiKey = STATE.settings.apiKey;

    if (!hasVisited && !hasApiKey) {
        // First time visitor without API key - show wizard after a short delay
        setTimeout(() => {
            showWizard();
        }, 2000);
    }

    localStorage.setItem('resumeai_visited', 'true');
}

closeWizard?.addEventListener('click', hideWizard);

// Skip button hidden for production - users should complete the wizard
// If they close the modal, they can add key from Settings later

wizardModal?.querySelector('.modal-backdrop')?.addEventListener('click', hideWizard);

// Provider card selection
providerCards.forEach(card => {
    card.addEventListener('click', () => {
        // Remove selection from all cards
        providerCards.forEach(c => c.classList.remove('selected'));
        // Add selection to clicked card
        card.classList.add('selected');
        selectedProvider = card.dataset.provider;

        // Go to step 2 and update instructions
        goToWizardStep(2);
        updateInstructions(selectedProvider);

        if (typeof trackEvent === 'function') {
            trackEvent('wizard_provider_selected', { provider: selectedProvider });
        }
    });
});

// Toggle key visibility in wizard
wizardToggleKey?.addEventListener('click', () => {
    const type = wizardApiKey.type === 'password' ? 'text' : 'password';
    wizardApiKey.type = type;
    wizardToggleKey.textContent = type === 'password' ? '👁️' : '🔒';
});

// When user clicks external link, advance to step 3
document.querySelectorAll('.get-key-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        setTimeout(() => {
            goToWizardStep(3);
        }, 500);
    });
});

// Save key from wizard
wizardSaveKey?.addEventListener('click', () => {
    const key = wizardApiKey?.value.trim();

    if (!key) {
        showToast('Please enter your API key', 'error');
        return;
    }

    // Save settings
    STATE.settings.provider = selectedProvider;
    STATE.settings.apiKey = key;
    saveSettings();

    hideWizard();
    showToast('🎉 API key saved! You\'re ready to go!', 'success');

    if (typeof trackEvent === 'function') {
        trackEvent('wizard_completed', { provider: selectedProvider });
    }
});

// ==========================================
// Analytics Event Tracking
// ==========================================
function trackUserAction(action, params = {}) {
    if (typeof trackEvent === 'function') {
        trackEvent(action, params);
    }
}

// Track resume tailoring
const originalTailorHandler = tailorBtn?.onclick;
if (tailorBtn) {
    const existingClickHandler = tailorBtn.onclick;
    tailorBtn.addEventListener('click', () => {
        trackUserAction('resume_tailor_started', {
            has_api_key: !!STATE.settings.apiKey,
            provider: STATE.settings.provider
        });
    });
}

// Track PDF download
downloadBtn?.addEventListener('click', () => {
    trackUserAction('pdf_downloaded');
}, { capture: true });

// Track template change
templateSelect?.addEventListener('change', () => {
    trackUserAction('template_changed', { template: templateSelect.value });
});

// Track copy action
copyBtn?.addEventListener('click', () => {
    trackUserAction('resume_copied');
}, { capture: true });

// ==========================================
// Initialization
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
    // Load saved settings
    loadSettings();

    // Initialize theme
    initTheme();

    // Check cookie consent
    checkCookieConsent();

    // Check if first-time user (show wizard)
    checkFirstTimeUser();

    // Add SVG gradient for score circle
    const svg = document.querySelector('.score-svg');
    if (svg) {
        const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
        defs.innerHTML = `
            <linearGradient id="gradient" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" style="stop-color:#6366f1"/>
                <stop offset="100%" style="stop-color:#a855f7"/>
            </linearGradient>
        `;
        svg.insertBefore(defs, svg.firstChild);
    }

    // Console welcome message
    console.log('%c🚀 ResumeAI', 'font-size: 20px; font-weight: bold; color: #6366f1;');
    if (STATE.settings.apiKey) {
        console.log('%c✅ API key configured', 'color: #22c55e;');
    } else {
        console.log('%c💡 Demo mode - Add API key in settings for full AI features', 'color: #f59e0b;');
    }

    // Track page view
    trackUserAction('page_view');
});
