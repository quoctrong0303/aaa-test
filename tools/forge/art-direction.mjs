// The visual rules every character and creature shares. The concept painter and the critic both read them, so they cannot drift apart.
export const WORLD = `Eclipse: The Last Dance, a melancholy dark-fantasy action RPG. The sun has fallen; ash snow, ruined cathedrals, dead gods, embers as the only warmth.
Style: high-quality stylised fantasy with anime-inspired realism. Believable anatomy and construction, elegant simplified forms, crisp shapes, hand-finished PBR materials (matte cloth, worn leather, brushed dark steel, aged brass, porcelain, charred bone). Never plastic, chibi, cartoonish or photographic.
Palette: ash grey, soot, midnight blue, ash rose, aged brass; one warm ember accent (#ff6a20) per design, near the focal point, about a tenth of the figure. No pure black or white.
Shape: one dominant shape idea readable in solid black, big-medium-small rhythm, detail gathered at the focal point with calm areas beside it, deliberate asymmetry. Nothing sticks out without a reason in the anatomy or the construction.`;
export const HUMANOID = `Humanoid standard: 7.3 to 8 heads tall, shoulders, waist, hips and limbs in natural relation; hands and feet of believable size. The face, or the mask, is appealing and intentional: clear eyes, nose, mouth and jaw. Hair falls in layered locks with a recognisable outline. Clothing is cut and layered like real garments, with collars, cuffs, belts, seams and boots; fabric, leather and metal are clearly different.`;
export const CREATURE = `Creature standard: a silhouette nobody mistakes for another creature. Anatomy grown from one real animal logic (skeleton, muscle, joints, where the weight rests), then pushed. Limbs meet the body at believable joints and could walk. Horns, spines and plates grow along bone. One surface story (scales, fur, chitin, bone, crystal, char) with one place of corruption. It should frighten and be beautiful at once.`;
export const standard = (kind) => `${WORLD}\n${kind === 'humanoid' ? HUMANOID : CREATURE}`;

const SHEETS = {
  humanoid: 'exactly three full-body views of the same character standing in a relaxed A-pose with arms clear of the body and empty hands: straight front view on the left, exact side view facing left in the middle, straight back view on the right.',
  creature: 'exactly three full-body views of the same creature in one neutral standing pose, all legs on the ground and separated from each other, mouth slightly open: exact side view facing left on the left, straight front view in the middle, straight back view on the right.',
};
export const sheetPrompt = (a) => `Professional game character model sheet, orthographic: ${a.layout || SHEETS[a.kind]} Same design, scale and ground line in every view, views well apart, nothing cropped, nothing overlapping. Plain flat light grey background (#b8b8b8), soft even light, no cast shadows, no floor line, no text, no labels, no extra drawings.\n\n${standard(a.kind)}\n\n${a.name}: ${a.brief}`;
/** What each category of the review is worth; the weights are the project's quality standard. Anatomy and proportions share one weight. */
export const WEIGHTS = { silhouette: 20, proportions: 10, anatomy: 10, reference: 20, face: 15, materials: 10, details: 10, style: 5 };
/** A high average must not hide a broken face, body or outline: any of these below the floor fails the asset. */
export const FLOORS = { silhouette: 65, proportions: 65, anatomy: 65, reference: 65, face: 65 };
export const PASS = 80;
