/* ════════════════════════════════════════════════════════════════
   SITE SETTINGS — the one file you edit to add a new tool.

   To add a tool:
     1. Copy  tools/new-tool-template/  to  tools/<your-tool-id>/
     2. Add an entry to `tools` below (same id as the folder name).
     3. Commit & push. It shows up on the home page automatically.
═════════════════════════════════════════════════════════════════ */
window.SITE = {
  name: 'Tyse Fam',
  tagline: 'our little corner of the internet',

  // Used for the greeting on the home page.
  people: ['Mitch', 'Ellie'],

  /* Where family data is saved (Supabase project "Tyse Fam"). Shared by every tool.
     Both values are meant to be public: the guest list + database rules are what
     keep data private. Blank them out to save in each browser only. */
  supabase: {
    url: 'https://bhjyybdztvmpyzynkvje.supabase.co',
    key: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJoanl5YmR6dHZtcHl6eW5rdmplIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE1MzQ3MTcsImV4cCI6MjEwNzExMDcxN30.qjm845xs5RRwTN_wYzSVp4WOsyMBns0F20oxT64-1oc'
  },

  /* The groups pages are sorted into: in the home page's "All pages" panel and the ☰ menu.
     A tool's `group` below is one of these ids. */
  groups: [
    { id: 'food',  name: 'Food',           emoji: '🍳' },
    { id: 'home',  name: 'House & family', emoji: '🏡' },
    { id: 'me',    name: 'Me',             emoji: '💪' },
    { id: 'learn', name: 'Learn',          emoji: '📚' },
    { id: 'play',  name: 'Play',           emoji: '🥚' }
  ],

  /* Every tool on the site, in the order they appear in their group.
       id          folder name under tools/ (also keeps its saved data separate)
       group       which group it's listed under (see `groups` above)
       name        shown on the card and in the menu
       emoji       card icon
       description one short line
       color       meadow | sky | peach | blossom | sun
       hidden      true = keep it off the home page (e.g. while building it)
       only        ['Mitch'] = show it only to these people (on the home page and ☰ menu) */
  tools: [
    {
      id: 'wanderlings',
      group: 'play',
      name: 'Wanderlings',
      emoji: '🥚',
      description: 'Every walk hatches an egg. Collect creatures, grow a garden, and wander a little further.',
      color: 'blossom'
    },
    {
      id: 'statsborger',
      group: 'learn',
      name: 'Statsborgerprøven',
      emoji: '📚',
      description: 'Study for the Norwegian citizenship test: notes, practice questions, timed mock exams and flashcards.',
      color: 'sky'
    },
    {
      id: 'teoriprove',
      group: 'learn',
      name: 'Teoriprøven',
      emoji: '🚗',
      description: 'Study for the class B driving theory test: notes, road signs, practice questions, timed mock exams and flashcards.',
      color: 'peach'
    },
    {
      id: 'norskprove',
      group: 'learn',
      name: 'Norskprøven',
      emoji: '🗣️',
      description: 'Study for the Norwegian language test at B1–B2: grammar, reading, listening, writing and speaking practice.',
      color: 'blossom'
    },
    {
      id: 'calendar',
      group: 'home',
      name: 'Calendar',
      emoji: '📅',
      description: 'What’s coming up, from our shared Google Calendar.',
      color: 'meadow'
    },
    {
      id: 'cookbook',
      group: 'food',
      name: 'Cookbook',
      emoji: '📖',
      description: 'Our recipes: paste a link or a whole recipe and it’s sorted by meal, protein, cuisine, time, difficulty and cost.',
      color: 'sun'
    },
    {
      id: 'baby-tor',
      group: 'food',
      name: 'Baby Tor',
      emoji: '👶',
      description: 'Food and movement: starting solids (meal log, week plan, allergens, what to give when) plus floor play and motor milestones.',
      color: 'meadow'
    },
    {
      id: 'habits',
      group: 'me',
      name: 'Habits',
      emoji: '✅',
      description: 'Make a habit, tick the days you do it, and keep up with it from the iPhone widget.',
      color: 'meadow'
    },
    {
      id: 'trx',
      group: 'me',
      name: 'TRX Training',
      emoji: '🏋️',
      description: 'Suspension-strap exercises with diagrams, ready-made workouts, your own workouts and a timer that talks you through them.',
      color: 'peach'
    },
    {
      id: 'energy',
      group: 'home',
      name: 'Energy',
      emoji: '⚡',
      description: 'Power prices, electricity use and the bills for both houses: Tibber, BKK and Elvia.',
      color: 'sun'
    },
    {
      id: 'baseball',
      group: 'me',
      name: 'Baseball Stats',
      emoji: '⚾',
      description: 'Mitch’s career numbers from college, London and Bergen: batting, pitching, fielding and charts.',
      color: 'sky'
    },
    {
      id: 'health',
      group: 'me',
      name: 'Health',
      emoji: '🫀',
      description: 'Recovery and training from your Garmin watch: HRV, sleep, readiness and workouts.',
      color: 'blossom',
      only: ['Mitch']
    },
    {
      id: 'finances',
      group: 'me',
      name: 'Finances',
      emoji: '💰',
      description: 'Your YNAB budget in depth: cash flow, spending changes, regular payments, patterns and net worth.',
      color: 'meadow',
      only: ['Mitch']
    },
    {
      id: 'cars',
      group: 'home',
      name: 'Cars',
      emoji: '🚗',
      description: 'Brus and Snøskred: specs, service history, tires and fuel use.',
      color: 'sun'
    },
    {
      id: 'traditions',
      group: 'home',
      name: 'Traditions',
      emoji: '🕯️',
      description: 'Family values, the traditions and rituals worth keeping, and things to remember for when the kids are older.',
      color: 'peach'
    },
    {
      id: 'projects',
      group: 'home',
      name: 'Projects',
      emoji: '🛠️',
      description: 'Chores, weekend jobs and the big long-term projects: who, when, steps and what to buy for them.',
      color: 'meadow'
    },
    {
      id: 'to-buy',
      group: 'home',
      name: 'To Buy',
      emoji: '🛍️',
      description: 'Things you want to buy one day, so they don’t get forgotten: ski crampons, a stroller, paint…',
      color: 'peach'
    },
    {
      id: 'floor-plan',
      group: 'home',
      name: 'Floor Plan',
      emoji: '📐',
      description: 'The house drawn to scale: add furniture in your own sizes, drag it around and see what fits.',
      color: 'sky'
    },
    {
      id: 'packing',
      group: 'home',
      name: 'Packing',
      emoji: '🧳',
      description: 'Shared packing lists for weekends away, day trips and the other house, with baby things counted for you.',
      color: 'peach'
    },
    {
      id: 'new-tool-template',
      group: 'home',
      name: 'New Tool Template',
      emoji: '🧪',
      description: 'Starter page to copy when building a new tool.',
      color: 'sky',
      hidden: true
    }
  ]
};
