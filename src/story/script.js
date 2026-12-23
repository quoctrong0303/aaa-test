// Every word of Chapter I. who: S Sera, Y you, A Azrael, N narration.
export const TITLE = 'The Last Dance';
export const NAMES = { S: 'Sera', Y: 'Godslayer', A: 'Azrael' };
export const INTRO = [
  'On the longest night of the year, a dying queen asked the sun for one dance.',
  'He loved her. When the music slowed, he could not bear to hear it end.',
  'So Azrael swallowed the light, and held the evening still. Seven years, one unfinished waltz.',
  'You were guarding the door that night. You have come back to let the song end.',
];
export const MEET = [
  ['S', 'Stop there. Hands where the light can find them.'],
  ['S', 'You cast a shadow. Nothing on this road has cast a shadow in seven years.'],
  ['Y', 'You were the lamp girl. At the solstice ball.'],
  ['S', 'Sera. They sent me out for oil just before the last waltz. I came back to a room full of ash, still holding hands.'],
  ['S', 'And you are the Godslayer. You stood at the court doors. You heard it happen.'],
  { ask: 'She lifts the lantern to see your face.', opts: [
    { id: 'door', t: 'I heard the music slow. I told myself it was the wind.', r: [['S', 'Seven years is a long time to blame the wind.'], ['S', 'But you came back. That counts for something. It has to.']] },
    { id: 'end', t: 'I came to end it. That is all.', r: [['S', 'Good. Then we want the same thing, and we need not be friends.'], ['S', 'My brother was dancing that night. I would like him to be allowed to sit down.']] },
  ] },
  ['S', 'The Sunfall Arch is sealed with his fire. Only true daylight opens it, and one ember of that is left.'],
  ['S', 'The priests hid it in the crypt behind the Beheaded God, past the battlefield, to the west. The choir guards it. They never stopped singing.'],
  ['S', 'I know the way. I have never had anyone to walk it with. Come.'],
];
export const ARCH = [
  ['S', 'Listen. You can hear the strings from here.'],
  ['S', 'Everyone on that floor is one step from finished. He has kept them there for seven years, and he calls it love.'],
  { ask: 'The ember stirs in your hand, warm as a living thing.', opts: [
    { id: 'mercy', t: 'He was my friend once. I will tell him it is over.', r: [['S', 'Then tell him gently. And if he will not listen, tell him the other way.']] },
    { id: 'wrath', t: 'He had seven years to let them go.', r: [['S', 'He did. So did you.'], ['S', 'Do not hate him so hard that you forget who you came for.']] },
  ] },
  ['S', 'I cannot go in. If I see my brother dancing I will take his hand, and then there will be two of us.'],
  ['S', 'I will hold the lantern here. Come back to it.'],
];
export const EPILOGUE = (c) => [
  ['S', 'It stopped. Did you hear? It played the last note, and it stopped.'],
  ['S', 'They let go of each other, all of them. Like people who had simply had a lovely evening.'],
  c.arch === 'wrath' ? ['Y', 'He asked me if it was morning.'] : ['Y', 'I told him it was morning. He said thank you.'],
  c.echoes >= 6 ? ['S', 'You stopped for every voice along the road. Someone should remember what they said. I am glad it is you.'] : ['S', 'My brother looked straight at me. He looked tired, and happy. Then he was light.'],
  c.meet === 'door' ? ['S', 'You can stop guarding that door now.'] : ['S', 'You said that was all you came for. You are still here, though.'],
  ['Y', 'Sera. The music.'],
  ['S', '...That is not our orchestra.'],
];
export const HOOK = [
  'Far beneath the court, in a hall no map remembers, someone began to tune a violin.',
  'Azrael was the youngest of seven.',
];
// Voices left in the ash. pos is [x, z]; r is how close you must stand.
export const ECHOES = [
  { id: 'late', x: 2.8, z: 109, name: 'Two guests, running late', t: '"Hurry, they are tuning already!"\n"Slow down. It is the longest night of the year. We have time."', s: 'They were almost at the door.' },
  { id: 'soldier', x: -7.4, z: 73, name: 'A captain of the third year', t: 'We marched on the court to free them. He did not lift a hand. The light came through the windows and we were beautiful, and then we were this.', s: 'Three armies tried. That was the last.' },
  { id: 'hand', x: 32, z: 34.5, name: 'The mason who carved the hand', t: 'The queen asked me to carve the god with his palm open. You cannot dance with a fist, she said. He laughed until the lamps shook.', s: 'I remember that laugh. You could hear it in the kitchens.' },
  { id: 'priest', x: -56, z: 45.6, name: 'The high priest\'s confession', t: 'We struck the head from our own god so that it would not have to look east and see what its brother had done.', s: 'The crypt is just behind the temple. Mind the great root.' },
  { id: 'queen', x: -62, z: -3.6, name: 'Queen Ilyane, on the last evening', t: '"I am not afraid of it ending, Azrael. I am afraid that you will never learn how."', s: 'That is her voice. She came down here to pray, before the dance.' },
  { id: 'door', x: -6.8, z: 1.5, name: 'Your own voice, at the court doors', t: 'The music is slowing. It is late, and they are happy. Leave them a moment longer. It is only the wind.', s: 'I will not tell anyone what that one said.' },
];
export const BARKS = {
  bridge: ['S', 'Thralls ahead. They were the watch. Now they only hate the light.'],
  cantor: ['S', 'A cantor! Its song flies slow. Strike it as it reaches you and it flies back.'],
  temple: ['S', 'The Beheaded God still blesses the thirsty. Rest at the altar, then go around the back.'],
  crypt: ['S', 'Quiet now. Listen. They are still on the same verse.'],
  choir: ['S', 'It is quiet. Seven years, and it is finally quiet.'],
  ember: ['S', 'It knows you. Look, it is leaning toward the arch.'],
  wyrm: ['S', 'It smells the ember! When its throat burns, get out from in front of it.'],
  wyrmdown: ['S', 'It has not eaten daylight in seven years. Neither have we. Come, the arch.'],
  low: ['S', 'You are bleeding badly. Drink an ember!'],
  p2: ['A', 'She was counting the steps. I could not let her reach the last one.'],
  p3: ['A', 'One more turn. Only one more.'],
};
// target: [x, z] or null; text shown in the quest panel.
export const GOALS = [
  { t: 'Speak with the lantern-bearer by the fire', at: [2.2, 165] },
  { t: 'Cross the bridge and follow the road to the Beheaded God', at: [-56, 38] },
  { t: 'Go down into the crypt behind the temple', at: [-62, 13] },
  { t: 'Silence the choir', at: null },
  { t: 'Take the last ember from the altar', at: [-62, -12.6] },
  { t: 'Carry the ember to the Sunfall Arch', at: [0, -5] },
  { t: 'Walk into the Sunfall Court and face Azrael', at: [0, -34] },
];
