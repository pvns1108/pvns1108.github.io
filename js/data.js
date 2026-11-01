// All portfolio facts live here. Edit this file to update the city:
// every sign, billboard, panel and the classic view are generated from it.
// Only publish real details and working links. Empty strings and empty lists are skipped.

export const portfolio = {
  worldTitle: 'PK CITY',
  worldTagline: 'A portfolio you can drive through',

  name: 'Prakash Kumar',
  role: 'Developer & AI Builder · B.Tech CSE at PSIT',
  location: 'Varanasi / Kanpur, India',
  photo: 'assets/prakash.jpg',
  availability: 'Open to internships & collaborations',
  intro:
    'Computer Science undergraduate at PSIT, Kanpur, building at the intersection of Python automation, ' +
    'AI/LLM integration and modern, responsive web development.',
  about: [
    'I’m a Computer Science & Engineering student at Pranveer Singh Institute of Technology (PSIT), Kanpur, ' +
      'with hands-on experience in Python automation, AI/LLM integration and modern web development.',
    'Most of what I learn, I learn by building: voice-driven assistants, responsive interfaces and rapid ' +
      'prototypes made under hackathon pressure at IIT BHU, Adobe and IIMT University Meerut. Alongside that ' +
      'I’ve completed job simulations with Tata, Deloitte and Goldman Sachs, and courses from Anthropic and ' +
      'Infosys Springboard.',
  ],
  facts: [
    { label: 'Based in', value: 'Varanasi / Kanpur' },
    { label: 'Studying', value: 'B.Tech CSE · PSIT' },
    { label: 'Focus', value: 'AI · Automation · Web' },
  ],

  education: [
    {
      sign: 'PSIT',
      school: 'Pranveer Singh Institute of Technology (PSIT)',
      credential: 'Bachelor of Technology (B.Tech) in Computer Science & Engineering',
      place: 'Kanpur, India',
      status: 'Currently pursuing',
    },
    {
      sign: 'C.H.S. BHU',
      school: 'Central Hindu Boys School (C.H.S.), BHU',
      credential: 'Senior Secondary Education (Class XI – XII)',
      place: 'Varanasi, India',
      status: 'Completed',
    },
    {
      sign: 'SUNBEAM',
      school: 'Sunbeam English School, Bhagwanpur',
      credential: 'Secondary Education (till Class X)',
      place: 'Varanasi, India',
      status: 'Completed',
    },
  ],

  // One tower per group in the Technology District.
  skills: [
    {
      group: 'Programming Languages', sign: 'LANGUAGES',
      blurb: 'Python for automation and AI work, C / C++ for fundamentals, JavaScript for the web and SQL for data.',
      items: ['Python', 'C / C++', 'JavaScript', 'SQL'],
    },
    {
      group: 'Frontend Development', sign: 'FRONTEND',
      blurb: 'Clean, semantic and responsive interfaces that load fast and work across devices.',
      items: ['HTML5', 'CSS3', 'Bootstrap', 'Semantic HTML', 'Responsive Web Design'],
    },
    {
      group: 'Backend & APIs', sign: 'BACKEND',
      blurb: 'RESTful APIs, Python automation scripts and SQL-backed logic behind the interface.',
      items: ['RESTful APIs', 'Python Automation', 'SQL'],
    },
    {
      group: 'AI & Machine Learning', sign: 'AI + ML',
      blurb: 'Integrating LLMs and speech into real tools, from the Jarvis voice assistant to Claude-powered workflows and prompt engineering.',
      items: ['Claude API', 'Anthropic Tools', 'AI Fluency', 'Prompt Engineering', 'Speech Recognition'],
    },
    {
      group: 'Data & Analytics', sign: 'DATA',
      blurb: 'Analysis, risk and GenAI-assisted analytics practised through the Tata, Deloitte and Goldman Sachs job simulations.',
      items: ['Data Analysis', 'GenAI-assisted Analytics', 'Risk Analysis', 'Data Storytelling'],
    },
    {
      group: 'Tools & Platforms', sign: 'TOOLS',
      blurb: 'The everyday toolkit for building, versioning and shipping.',
      items: ['Git', 'GitHub', 'GitHub Pages', 'VS Code', 'Linux', 'Windows'],
    },
  ],

  // One landmark per project on the Projects Boulevard, in this order.
  projects: [
    {
      id: 'freshlink',
      title: 'FreshLink',
      sign: 'FRESHLINK',
      tagline: 'AI food freshness & donation platform',
      category: 'AI · Full-Stack',
      description:
        'A full-stack platform that fights food waste: AI-assisted scans estimate freshness and read expiry dates, ' +
        'a priority engine ranks inventory by urgency, and an automation engine matches near-expiry surplus with ' +
        'nearby NGOs for pickup, with role-based dashboards for shops, households, NGOs and admins, plus alerts and analytics.',
      stack: ['React', 'Vite', 'Tailwind CSS', 'Node.js', 'Express', 'MongoDB'],
      image: 'assets/projects/freshlink.webp',
      links: [
        { label: 'Live demo', url: 'https://freshlink-jtbw.onrender.com' },
        { label: 'Source', url: 'https://github.com/pvns1108/freshlink' },
      ],
    },
    {
      id: 'psit-erp',
      title: 'Campus ERP',
      sign: 'CAMPUS ERP',
      tagline: 'PSIT digital campus management system',
      category: 'Web · Full-Stack',
      description:
        'A full-stack college ERP with student and admin portals: JWT authentication, profiles with photo, resume ' +
        'and certificate uploads, attendance and results via CSV bulk upload, notices, placements and notifications, ' +
        'login tracking, and PDF marksheets, transcripts and admit cards. Also packaged as an Android app with Capacitor.',
      stack: ['Node.js', 'Express', 'MongoDB', 'JWT', 'PDFKit', 'Capacitor'],
      image: 'assets/projects/psit-erp.webp',
      links: [
        { label: 'Live demo', url: 'https://erp-psit.onrender.com' },
        { label: 'Source', url: 'https://github.com/pvns1108/Erp_psit' },
      ],
    },
    {
      id: 'jarvis',
      title: 'Jarvis',
      sign: 'JARVIS',
      tagline: 'AI virtual desktop assistant',
      category: 'AI · Automation',
      description:
        'An intelligent voice-activated desktop assistant that executes system operations, manages applications and ' +
        'navigates the web, with conversational intent processing and low-latency responses for hands-free productivity. ' +
        'Built on a modular codebase designed for continuous feature growth and OS-level automation.',
      stack: ['Python', 'SpeechRecognition', 'Pyttsx3', 'AI APIs'],
      image: '',
      links: [{ label: 'GitHub profile', url: 'https://github.com/pvns1108' }],
    },
    {
      id: 'portfolio',
      title: 'Developer Portfolio',
      sign: 'PORTFOLIO',
      tagline: 'Personal website',
      category: 'Web · Frontend',
      description:
        'An interactive, mobile-responsive developer portfolio showcasing technical projects, hackathon achievements ' +
        'and contact channels, built with clean responsive layouts for fast loading and cross-device compatibility.',
      stack: ['React', 'Vite', 'Tailwind CSS', 'GitHub Pages'],
      image: '',
      links: [
        { label: 'Live site', url: 'https://pvns1108.github.io/prakash-kumar-portfolio/' },
        { label: 'Source', url: 'https://github.com/pvns1108/prakash-kumar-portfolio' },
      ],
    },
    {
      id: 'voiceshield',
      title: 'VoiceShield',
      sign: 'VOICESHIELD',
      tagline: 'Audio forensics & AI-voice detection',
      category: 'AI · Security',
      description:
        'A web app that analyses uploaded or recorded audio to estimate whether a voice is real or AI-generated, using ' +
        'the AASIST anti-spoofing model alongside waveform, spectrogram, pitch and signal-quality views, transcription ' +
        'and saved analysis reports.',
      stack: ['Next.js', 'TypeScript', 'FastAPI', 'PyTorch', 'AASIST'],
      image: '',
      links: [
        { label: 'Live demo', url: 'https://voiceshield-forensics.vercel.app/' },
        { label: 'Source', url: 'https://github.com/pvns1108/voiceshield-forensics' },
      ],
    },
    {
      id: 'caselink',
      title: 'CaseLink AI',
      sign: 'CASELINK',
      tagline: 'Complaint monitoring for institutions',
      category: 'AI · Full-Stack',
      description:
        'One view of every case across bureaus, with SLA tracking and explainable cross-bureau overlap detection with ' +
        'human review. Spring Boot API, React dashboard and a read-only MCP server. Prototype built on synthetic data only.',
      stack: ['Spring Boot', 'React', 'MCP server'],
      image: '',
      links: [{ label: 'Source', url: 'https://github.com/pvns1108/caselink-ai' }],
    },
  ],

  // Shown in the Certificates Plaza. `type` groups them: Course, Job Simulation, Hackathon.
  certificates: [
    { title: 'AI Fluency for Builders', issuer: 'CodePath.org & Anthropic', type: 'Course', date: '', image: 'assets/certificates/ai-fluency-for-builders.webp' },
    { title: 'Claude 101', issuer: 'Anthropic', type: 'Course', date: '', image: 'assets/certificates/claude-101.webp' },
    { title: 'GenAI Powered Data Analytics Job Simulation', issuer: 'Tata · Forage', type: 'Job Simulation', date: 'Jun 2026', image: 'assets/certificates/tata-genai-data-analytics.webp' },
    { title: 'Data Analytics Job Simulation', issuer: 'Deloitte · Forage', type: 'Job Simulation', date: 'Jun 2026', image: 'assets/certificates/deloitte-data-analytics.webp' },
    { title: 'Risk Job Simulation', issuer: 'Goldman Sachs · Forage', type: 'Job Simulation', date: 'Jul 2026', image: 'assets/certificates/goldman-sachs-risk.webp' },
    { title: 'DevHack 2026 · Participation', issuer: 'IIMT University, Meerut · GDG IIMT', type: 'Hackathon', date: '2026', credential: 'DEVHACK195', image: 'assets/certificates/devhack-2026.webp' },
    { title: 'Adobe University Hackathon · Participation', issuer: 'Adobe · Unstop', type: 'Hackathon', date: '9 Aug 2026', image: 'assets/certificates/adobe-hackathon.webp' },
    { title: 'HTML5 – The Language', issuer: 'Infosys Springboard', type: 'Course', date: '10 Aug 2026', image: 'assets/certificates/infosys-html5.webp' },
    { title: 'CSS3', issuer: 'Infosys Springboard', type: 'Course', date: '11 Aug 2026', image: 'assets/certificates/infosys-css3.webp' },
    { title: 'Twitter Bootstrap', issuer: 'Infosys Springboard', type: 'Course', date: '22 Sep 2026', image: 'assets/certificates/infosys-bootstrap.webp' },
  ],

  // Hackathons & competitions (Experience District).
  experience: [
    {
      sign: 'DEVHACK 2026',
      event: 'DevHack 2026',
      host: 'IIMT University, Meerut',
      role: 'Participant',
      period: '2026',
      team: 'Programming_for_miles',
      points: [
        'Built and deployed an MVP prototype during an intensive sprint.',
        'Focused on clean UI design and reliable backend logic.',
      ],
    },
    {
      sign: 'ADOBE HACK',
      event: 'Adobe University Hackathon',
      host: 'Adobe × Unstop',
      role: 'Participant & Problem Solver',
      period: '9 Aug 2026',
      team: '',
      points: ['Tackled real-world problem statements centred on digital workflows, creative technology and efficient software design.'],
    },
    {
      sign: 'SANGYAN',
      event: 'Sangyan Hackathon',
      host: 'IIT (BHU) Varanasi',
      role: 'Participant & Developer',
      period: '',
      team: '',
      points: [
        'A rigorous hackathon sprint to architect, prototype and pitch a functional technology solution.',
        'Collaborated within a team under strict deadline constraints and presented the final project to an expert jury.',
      ],
    },
  ],

  contact: {
    heading: 'Let’s build something meaningful.',
    blurb: 'Have an idea, a hackathon team that needs a builder, or an internship opening? Reach out by email, phone or LinkedIn.',
    email: 'pvns1108@gmail.com',
    phone: '+91 6394477644',
    github: 'https://github.com/pvns1108',
    linkedin: 'https://www.linkedin.com/in/prakash-kumar-rai-25aaa42b0',
    portfolio: 'https://pvns1108.github.io/prakash-kumar-portfolio/',
    resume: 'assets/Prakash_Kumar_Resume.pdf',
  },
};

// Headline numbers, derived from the lists above so they never go stale.
export const stats = [
  { value: portfolio.experience.length, label: 'Hackathons competed' },
  { value: portfolio.certificates.filter((c) => c.type !== 'Hackathon').length, label: 'Courses & simulations' },
  { value: portfolio.projects.length, label: 'Featured builds' },
];

// The drive, in story order. `z` is where the car stops on the main road.
export const districts = [
  { id: 'start', name: 'City Gate', short: 'Start', z: 0, color: '#ffb347' },
  { id: 'education', name: 'Education District', short: 'Education', z: -95, color: '#f2c46d' },
  { id: 'skills', name: 'Technology District', short: 'Skills', z: -190, color: '#53d6ff' },
  { id: 'projects', name: 'Projects Boulevard', short: 'Projects', z: -305, color: '#ff7a6b' },
  { id: 'certificates', name: 'Certificates Plaza', short: 'Certificates', z: -425, color: '#c3a6ff' },
  { id: 'experience', name: 'Experience District', short: 'Hackathons', z: -515, color: '#6ee7c8' },
  { id: 'contact', name: 'Contact Garage', short: 'Contact', z: -600, color: '#ffb347' },
];
