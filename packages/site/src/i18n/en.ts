import type { Copy } from './index.ts';

export const en: Copy = {
  nav: { home: 'The Game', pricing: 'Products & Prices', language: 'Language' },
  home: {
    lead: 'Gather 260 officers, build your city, and fight tactical battles with chess-like moves in the Three Kingdoms.',
    release: 'Launches 24 February 2027',
    see: 'See products and prices',
    features: [
      { title: 'Every move counts', body: 'Each officer takes the board as one of six pieces, with its own way of moving and its own reach. Officers with higher command act sooner.' },
      { title: 'A city of your own', body: 'Expand the palace to welcome more officers, harvest grain from your farmland, and prepare for battle at the academy and the forge.' },
      { title: 'Collect the stories', body: 'Bring together officers who share a bond to complete their story. There are {n} stories to collect.' },
    ],
    play: 'Play alone or together',
    playBody: 'Fight the AI, attack other players’ cities, or challenge someone who is online right now.',
  },
  pricing: {
    title: 'Products & Prices',
    intro: 'The game is free to start. The items below are digital products used inside the game, sold in its Market and season pass screens.',
    before: 'The game launches on 24 February 2027. Nothing can be purchased before then.',
    gold: 'Gold', goldSub: 'Used to recruit officers and buy goods in the Market.',
    goldName: '{n} gold',
    stipendBody: 'Lasts {days} days: {now} gold on the day you buy it, then {daily} gold every day. It does not renew automatically.',
    packBody: '{officers} · {gold} gold · {materials} building materials. One purchase per account.',
    packs: 'Packs', pass: 'Season pass', passBody: 'Unlocks the paid rewards of one open season. It can also be bought with {gold} gold. Sold only while a season is open.',
    tax: 'Prices are in US dollars and include tax. At checkout you can pay in your local currency, in which case a conversion fee may apply.',
  },
};
