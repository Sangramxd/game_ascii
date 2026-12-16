/*
 * dialogue.js -- everything Sangram and Ankita say before he kneels.
 * Edit the words freely; the game reads this file as it is.
 *
 * How it works
 *   - Sangram arrives, says his line ("he"), and the player (Ankita) picks one of the options.
 *   - Every option is warm (true) or cold (false) and says which line comes next ("next").
 *     "end" finishes the attempt.
 *   - If she gave at least `pass` warm answers, he says `win` and the proposal carries on.
 *     Otherwise he says `lose` and goes straight into the next plan, right there (he never leaves).
 *   - The last attempt should have pass: 0, so it always works out in the end.
 *
 * Rules for the text
 *   - Keep lines short: Sangram's bubble fits about 3 lines of 45 letters, hers about 3 lines of 36,
 *     options one line of about 70.
 *   - Words in (brackets) read as actions, e.g. "(keeps scrolling her phone)".
 *   - Node names (a1, a2_warm, ...) are just labels; they match the boxes on the flowchart.
 */
const DIALOGUE = [
  // ------------------------------------------------------------------ attempt 1: just him and the letter
  {
    title: '', subtitle: '',          // titles are only labels for you; the game doesn't show them
    prop: 'letter',                   // letter | flower | jump (crying + jumping) | floor (lying down with a flower)
    pass: 3,                          // warm answers needed (out of 4)
    start: 'a1',
    nodes: {
      a1: { he: 'Hi ankiiiiii!!!!!', options: [
        { she: 'heyyy sangram!! :)', warm: true, next: 'a2_warm' },
        { she: '(pretends not to see him)', warm: false, next: 'a2_cold' } ] },

      a2_warm: { he: 'you look so pretty cutuu. like, REALLY pretty.', options: [
        { she: 'ayee bhai hehe!! stoppp... thank you :)', warm: true, next: 'a3_warm' },
        { she: 'only today?', warm: false, next: 'a3_cold' } ] },
      a2_cold: { he: 'helloooo? ankita? it\'s me, Sangram?', options: [
        { she: 'okay okay, hi :)', warm: true, next: 'a3_warm' },
        { she: 'my favourite person ??? ACHA.', warm: false, next: 'a3_cold' } ] },

      a3_warm: { he: 'so... are you free this weekend?', options: [
        { she: 'maybe... why? :)', warm: true, next: 'a4_warm' },
        { she: 'i\'m washing my hair. all weekend.', warm: false, next: 'a4_cold' } ] },
      a3_cold: { he: 'i came all the way here, you know. like, all the way.', options: [
        { she: 'aww. sit down before you faint', warm: true, next: 'a4_warm' },
        { she: 'nobody asked you to run.', warm: false, next: 'a4_cold' } ] },

      a4_warm: { he: 'there\'s something i wanted to ask you. can i?', options: [
        { she: 'go on... i\'m listening', warm: true, next: 'end' },
        { she: 'is it quick? my food is getting cold, i am hungry', warm: false, next: 'end' } ] },
      a4_cold: { he: 'please? just one minute of your time?', options: [
        { she: 'fine. one minute. go.', warm: true, next: 'end' },
        { she: '(walks away humming)', warm: false, next: 'end' } ] },
    },
    win: 'okay. deep breath. this is for you...',
    lose: 'wait wait wait... plan b!',
  },

  // ------------------------------------------------------------------ attempt 2: with a flower
  {
    title: 'ATTEMPT 2', subtitle: 'plan b: a flower', prop: 'flower', pass: 1, start: 'b1',
    nodes: {
      b1: { he: 'okay, round two. i brought you a flower!', options: [
        { she: 'oh my god, it\'s so pretty', warm: true, next: 'b2_warm' },
        { she: 'is that from the neighbour\'s garden?', warm: false, next: 'b2_cold' } ] },
      b2_warm: { he: 'a pretty flower for a prettier girl.', options: [
        { she: 'okay, that was smooth', warm: true, next: 'end' },
        { she: 'that line is older than both of us.', warm: false, next: 'end' } ] },
      b2_cold: { he: '...yes. but it\'s the thought that counts?', options: [
        { she: 'okay, it is kind of sweet', warm: true, next: 'end' },
        { she: 'go and give it back from where you stole.', warm: false, next: 'end' } ] },
    },
    win: 'phew. so, about that question...',
    lose: 'okay... plan c it is.',
  },

  // ------------------------------------------------------------------ attempt 3: crying and jumping
  {
    title: 'ATTEMPT 3', subtitle: 'plan c: tears + jumping', prop: 'jump', pass: 1, start: 'c1',
    nodes: {
      c1: { he: 'ankitaaaa pleaaase talk to meeee (sobbing, jumping)', options: [
        { she: 'oh no, stop crying, i\'m here', warm: true, next: 'c2_warm' },
        { she: 'is this a new dance trend?', warm: false, next: 'c2_cold' } ] },
      c2_warm: { he: '(sniff) really? you mean it?', options: [
        { she: 'yes, you big babi. come here', warm: true, next: 'end' },
        { she: '...i meant stop being so loud.', warm: false, next: 'end' } ] },
      c2_cold: { he: 'no, these are REAL tears! look! (jumps higher)', options: [
        { she: 'okay okay, you win. talk.', warm: true, next: 'end' },
        { she: 'your jumping form is terrible.', warm: false, next: 'end' } ] },
    },
    win: '(wipes tears) okay. i\'m okay. listen...',
    lose: '(cries even harder and throws himself on the floor)',
  },

  // ------------------------------------------------------------------ attempt 4: lying on the floor with a flower
  {
    title: 'ATTEMPT 4', subtitle: 'plan d: the floor', prop: 'floor', pass: 0, start: 'd1',
    nodes: {
      d1: { he: '(lying on the floor, holding a flower) i\'m not getting up until you talk to me.', options: [
        { she: 'get up, you idiot :)', warm: true, next: 'end' },
        { she: '...fine. you have my full attention.', warm: true, next: 'end' } ] },
    },
    win: '(jumps up instantly) great! so...',
    lose: '',
  },
];
