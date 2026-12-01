/**
 * The questions, and real answers to them.
 *
 * Written from what ReadHub actually does today rather than from what a
 * marketing page would like to be able to say. Three of them are deliberately
 * careful.
 *
 * The pricing answer describes *allowances*, not a feature list. Plans carry
 * a number per feature now -- how many buddies, how many groups -- so "some
 * advanced options may require a paid plan" described a product we no longer
 * have: it implies a feature you either get or do not, when the real shape is
 * a limit that a plan raises. It says "may" throughout because every feature
 * currently ships ungated, so anything stated as fact would be wrong half the
 * time, and the page must not need a redeploy at the exact moment an
 * administrator flips a switch.
 *
 * The lapse answer exists because that is the question people actually ask
 * before paying, and because the honest answer is reassuring: nothing is
 * deleted, and anything held comes back on renewal.
 *
 * The mobile answer does not claim an app in a store nobody can download from
 * yet. A landing page that oversells is a support ticket with extra steps.
 */
export const FAQS = [
  {
    q: 'What is ReadHub Study?',
    a: 'ReadHub Study is a reading and learning platform that helps students build consistent reading habits through book discovery, progress tools, community, and accountability. You keep your books in one library, track how far you have got, and read alongside people doing the same.',
  },
  {
    q: 'Who can use ReadHub Study?',
    a: 'It is built around university students and the way a term actually runs, but nothing stops anyone from using it. If you want to read more regularly and would rather not do it alone, it will suit you.',
  },
  {
    q: 'Is ReadHub Study free?',
    a: 'Yes. Creating an account is free, and the core of ReadHub — your library, progress tracking, reading goals and communities — is free to use. Some features may carry a limit on a free account, such as how many people you read alongside at once, and a paid plan raises it. Where a limit applies you will see the number before you reach it, not after. We will not quietly take away something you already rely on.',
  },
  {
    q: 'How do I discover books?',
    a: 'Explore shows books other readers have chosen to share, with the most read surfacing as Trending. When you find one you want, adding it puts your own copy in your library, with your own progress and notes. You can also search your library and filter by what you are reading, what you have finished, and what you uploaded.',
  },
  {
    q: 'What are Reading Communities?',
    a: 'Communities are spaces readers join around a shared interest, a course, or a campus. Inside one you can start reading groups around a particular book, discuss what you are reading, and keep going together. Community owners can set rules, invite members, and appoint moderators and admins to help run the space.',
  },
  {
    q: 'How does Reading Buddy work?',
    a: 'You tell us a little about how you read, and we suggest a compatible partner. Once you both accept, you get a private space: one book you are reading together, a progress bar each, and a thread to talk in. The two bars sit side by side and are never framed as ahead or behind, because the point is encouragement rather than competition.',
  },
  {
    q: 'Can I upload my own books?',
    a: 'Yes. PDF and EPUB files both work, and they open in the reader with your page position, highlights and notes kept as you go. Anything you upload is private to you unless you choose to share it, and you can turn sharing off again at any time.',
  },
  {
    q: 'Can I use ReadHub Study on my phone?',
    a: 'Yes. ReadHub works in any mobile browser, and the layout is built for a phone screen rather than squeezed into one. Native Android and iOS apps are in progress; until they are released, the web app is the way to read on your phone.',
  },
  {
    q: 'How do I join the ReadHub Learning Community?',
    a: 'Create an account, open Community, and either join one that is already running or start your own. Some communities are open to anyone, and some use an invite link the owner shares, so you may need that link from whoever runs the space.',
  },
  {
    q: 'What happens if I stop paying?',
    a: 'Your account goes back to the free allowance and nothing you made is deleted. If you are over a free limit — more reading groups than a free community allows, say — the extra ones stay exactly where they are but cannot be opened until you renew. Renewing brings all of them back untouched. Choosing a smaller plan on purpose is different: there you keep everything you can already reach, and simply cannot add more until you are back under the limit.',
  },
  {
    q: 'How can I contact the ReadHub team?',
    a: 'Email hello@readhub.study. We read everything that comes in — questions, problems, and especially the things you expected to work and found did not.',
  },
];
