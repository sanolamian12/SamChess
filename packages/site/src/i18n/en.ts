import type { Copy } from './index.ts';

export const en: Copy = {
  nav: { battle: 'Battle', officers: 'Officers', city: 'City', stories: 'Stories', pricing: 'Prices', language: 'Language', home: 'Home', contact: 'Contact', unrated: 'This game has not yet been classified in Australia. Check its classification before it is released.' },
  home: {
    call: 'The next move could win the realm. It’s yours.',
    lead: 'Gather {n} officers of the Three Kingdoms and outplay your rivals, one chess-like move at a time.',
    release: 'Coming in the first half of 2027',
    platform: 'A download for Windows PC',
    see: 'See the battle', download: 'Download',
    battle: {
      title: 'Move like chess. Turn the tide with a unique skill.',
      body: 'Each officer takes the board as one of six pieces. The piece decides where they walk and what they can strike; their unique skill changes everything else.',
      pick: 'Choose a piece',
      move: 'Can move here', attack: 'Can strike here', video: 'Battle footage from the game', pause: 'Pause video', resume: 'Resume video',
    },
    officers: {
      title: '{n} legends, each with a unique skill',
      might: 'Might', intellect: 'Intellect', leadership: 'Command', voice: 'Hear the line', pick: 'Choose an officer',
    },
    duel: { title: 'Ride out for a duel', body: 'In the middle of a battle, two officers can meet one on one. Read your rival, win, and ride back to the board with the momentum.' },
    city: {
      title: 'A city where the sun sets on your time',
      body: 'Expand the palace to welcome more officers and harvest grain from your farmland. Study tactics at the academy and prepare weapons at the forge. The sky over your city follows your own clock.',
      day: 'Day', dusk: 'Dusk', night: 'Night',
    },
    stories: { title: 'Gather the officers, unroll the story', body: 'Bring together everyone who shares a bond to complete their story. There are {n} to collect.', prev: 'Previous story', next: 'Next story' },
    end: { title: 'The gates open in the first half of 2027', body: 'Free to start.' },
  },
  pricing: {
    title: 'Products & Prices',
    intro: 'The game is free to start. The items below are digital products used inside the game, sold in its Market and season pass screens.',
    before: 'We aim to launch in the first half of 2027. The game opens in each country after it receives the rating required there, and nothing can be purchased before then.',
    gold: 'Gold', goldSub: 'Used to recruit officers and buy goods in the Market. Recruitment is random: you cannot choose which officer you get.',
    goldName: '{n} gold',
    stipendBody: 'Lasts {days} days: {now} gold and a full grain store the moment you buy it, then {daily} gold by in-game mail on each day you log in. Every building in your city keeps working throughout. It does not renew automatically.',
    packBody: '{officers} · {gold} gold · {materials} building materials. One purchase per account.',
    packs: 'Packs', pass: 'Season pass', passBody: 'Unlocks the paid rewards of one open season. It can also be bought with {gold} gold. Sold only while a season is open.',
    tax: 'Prices are in US dollars and include tax. At checkout you can pay in your local currency, in which case a conversion fee may apply.',
  },
};
