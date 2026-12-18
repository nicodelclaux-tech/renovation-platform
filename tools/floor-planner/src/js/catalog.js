/* ---------------------------------------------------------------------------
 * Catalogue, personal inventory, starting layout and planning notes.
 * Sizes are in centimetres: w = width (left–right), d = depth (back–front),
 * h = height. Every piece is drawn with its back at the top (-y) of its local
 * frame, so "front" is +y before rotation.
 * ------------------------------------------------------------------------- */

const CATEGORIES = [
  ['living', 'Living'], ['dining', 'Dining'], ['bedroom', 'Bedroom'], ['storage', 'Storage'],
  ['office', 'Office'], ['kids', 'Kids'], ['kitchen', 'Kitchen & utility'], ['bath', 'Bathroom'],
  ['lighting', 'Lighting'], ['rugs', 'Rugs'], ['decor', 'Plants & decor'], ['outdoor', 'Outdoor & parking'],
  ['other', 'Planning shapes'],
];

/* [id, name, category, shape, w, d, h, colour, extra] */
const CATALOGUE_ROWS = [
  ['sofa2', '2-seat sofa', 'living', 'sofa', 165, 90, 80, '#9aa4a8', { seats: 2 }],
  ['sofa3', '3-seat sofa', 'living', 'sofa', 215, 95, 80, '#8a949c', { seats: 3 }],
  ['sofa4', '4-seat sofa', 'living', 'sofa', 260, 100, 80, '#b4ab9a', { seats: 4 }],
  ['loveseat', 'Loveseat', 'living', 'sofa', 140, 85, 80, '#c6b29b', { seats: 2 }],
  ['corner', 'Corner sofa (L-shape)', 'living', 'sectional', 280, 210, 80, '#a3aca4', {}],
  ['chaise', 'Sofa with chaise', 'living', 'chaise', 245, 160, 80, '#c2b8a6', {}],
  ['armchair', 'Armchair', 'living', 'armchair', 85, 85, 85, '#c9a98a', {}],
  ['wingchair', 'Wingback chair', 'living', 'armchair', 80, 88, 105, '#6f7f73', {}],
  ['accent', 'Accent chair', 'living', 'armchair', 70, 75, 78, '#d8c7b0', {}],
  ['ottoman', 'Ottoman / footstool', 'living', 'ottoman', 90, 60, 42, '#cfc4b2', {}],
  ['pouf', 'Pouf', 'living', 'roundottoman', 50, 50, 40, '#bfa587', {}],
  ['coffee', 'Coffee table', 'living', 'table', 120, 60, 42, '#9a7652', { low: true }],
  ['coffeeRound', 'Round coffee table', 'living', 'roundtable', 90, 90, 40, '#7c6048', { low: true }],
  ['sideTable', 'Side table', 'living', 'roundtable', 45, 45, 55, '#4a423c', { low: true, small: true }],
  ['console', 'Console table', 'living', 'console', 120, 35, 80, '#5b4636', {}],
  ['tvunit', 'TV / media unit', 'living', 'media', 180, 45, 50, '#4b3a2f', {}],
  ['tv', 'TV on stand', 'living', 'tv', 145, 30, 90, '#1d2024', {}],
  ['fireplace', 'Fireplace surround', 'living', 'fireplace', 140, 30, 110, '#e6e1d8', {}],
  ['piano', 'Upright piano', 'living', 'piano', 150, 60, 125, '#1f1a17', {}],

  ['dine4', 'Dining table, 4 seats', 'dining', 'table', 120, 80, 75, '#a47b52', {}],
  ['dine6', 'Dining table, 6 seats', 'dining', 'table', 180, 90, 75, '#a47b52', {}],
  ['dine8', 'Dining table, 8 seats', 'dining', 'table', 240, 100, 75, '#8d6a47', {}],
  ['dineRound4', 'Round dining table, 4 seats', 'dining', 'roundtable', 110, 110, 75, '#b38c62', {}],
  ['dineRound6', 'Round dining table, 6 seats', 'dining', 'roundtable', 140, 140, 75, '#b38c62', {}],
  ['dchair', 'Dining chair', 'dining', 'chair', 46, 52, 85, '#7d6550', {}],
  ['dbench', 'Dining bench', 'dining', 'bench', 140, 38, 45, '#a47b52', {}],
  ['barstool', 'Bar stool', 'dining', 'stool', 40, 40, 75, '#37383a', {}],
  ['sideboard', 'Sideboard', 'dining', 'cabinet', 180, 45, 80, '#6b5442', {}],
  ['dresser', 'Kitchen dresser', 'dining', 'cabinet', 110, 45, 200, '#d9d3c7', { tall: true }],

  ['bedSingle', 'Single bed (90 × 190)', 'bedroom', 'bed', 97, 200, 100, '#d9d6cf', {}],
  ['bedSmallDouble', 'Small double (120 × 190)', 'bedroom', 'bed', 128, 200, 100, '#d9d6cf', {}],
  ['bedDouble', 'Double bed (135 × 190)', 'bedroom', 'bed', 145, 205, 105, '#d9d6cf', {}],
  ['bedKing', 'King bed (150 × 200)', 'bedroom', 'bed', 160, 215, 110, '#d9d6cf', {}],
  ['bedSuperKing', 'Super king (180 × 200)', 'bedroom', 'bed', 190, 215, 110, '#d9d6cf', {}],
  ['nightstand', 'Bedside table', 'bedroom', 'nightstand', 45, 40, 55, '#b99468', {}],
  ['chest', 'Chest of drawers', 'bedroom', 'cabinet', 90, 48, 85, '#b99468', { drawers: true }],
  ['tallboy', 'Tallboy', 'bedroom', 'cabinet', 60, 45, 130, '#b99468', { drawers: true, tall: true }],
  ['wardrobe2', 'Double wardrobe', 'bedroom', 'wardrobe', 100, 60, 200, '#e3ddd2', {}],
  ['wardrobe3', 'Triple wardrobe', 'bedroom', 'wardrobe', 150, 60, 200, '#e3ddd2', {}],
  ['wardrobeRun', 'Fitted wardrobe run (2.5 m)', 'bedroom', 'wardrobe', 250, 60, 236, '#efebe4', {}],
  ['dressing', 'Dressing table', 'bedroom', 'desk', 100, 45, 75, '#d2c2ab', {}],
  ['bedbench', 'End-of-bed bench', 'bedroom', 'bench', 120, 40, 45, '#8d877c', { soft: true }],
  ['floorMirror', 'Floor mirror', 'bedroom', 'mirror', 60, 35, 170, '#c9b48a', {}],

  ['bookcase', 'Bookcase', 'storage', 'bookcase', 80, 30, 200, '#7a5a3c', {}],
  ['bookcaseWide', 'Wide bookcase', 'storage', 'bookcase', 160, 38, 200, '#7a5a3c', {}],
  ['cubeShelf', 'Cube shelving 4 × 4', 'storage', 'bookcase', 147, 39, 147, '#ece8e1', {}],
  ['tallCabinet', 'Tall cabinet', 'storage', 'wardrobe', 80, 45, 180, '#5a4a3e', {}],
  ['shoe', 'Shoe cabinet', 'storage', 'cabinet', 80, 30, 100, '#e7e2da', {}],
  ['coatstand', 'Coat stand', 'storage', 'coatstand', 45, 45, 180, '#2f3033', {}],

  ['desk', 'Desk', 'office', 'desk', 140, 70, 75, '#a8794c', {}],
  ['deskSmall', 'Small desk', 'office', 'desk', 100, 55, 75, '#c9a77d', {}],
  ['deskCorner', 'Corner desk', 'office', 'cornerdesk', 150, 150, 75, '#a8794c', {}],
  ['officeChair', 'Office chair', 'office', 'officechair', 65, 65, 110, '#2c2f33', {}],
  ['filing', 'Filing cabinet', 'office', 'cabinet', 40, 60, 100, '#8a9096', { drawers: true }],

  ['bunk', 'Bunk bed', 'kids', 'bunk', 97, 200, 160, '#c9b79c', {}],
  ['toddler', 'Toddler bed', 'kids', 'bed', 77, 146, 70, '#e6dccd', {}],
  ['cot', 'Cot', 'kids', 'cot', 70, 130, 90, '#efe9df', {}],
  ['changing', 'Changing unit', 'kids', 'cabinet', 80, 50, 90, '#efe9df', { drawers: true }],
  ['toybox', 'Toy storage', 'kids', 'cabinet', 90, 40, 60, '#d1b98f', {}],

  ['island', 'Kitchen island', 'kitchen', 'cabinet', 180, 90, 90, '#f1efea', { worktop: true }],
  ['fridge', 'Fridge freezer', 'kitchen', 'appliance', 60, 65, 185, '#e9ebed', {}],
  ['range', 'Range cooker', 'kitchen', 'appliance', 90, 60, 90, '#2f3237', { hob: true }],
  ['trolleyK', 'Kitchen trolley', 'kitchen', 'trolley', 75, 40, 85, '#7e6b53', {}],
  ['washer', 'Washing machine', 'kitchen', 'appliance', 60, 60, 85, '#f2f3f4', { drum: true }],

  ['bath', 'Freestanding bath', 'bath', 'bath', 170, 75, 60, '#f5f5f3', {}],
  ['vanity', 'Vanity unit', 'bath', 'cabinet', 80, 45, 85, '#e5e0d8', {}],
  ['laundry', 'Laundry basket', 'bath', 'roundottoman', 40, 40, 60, '#c9b48a', {}],

  ['floorlamp', 'Floor lamp', 'lighting', 'lamp', 35, 35, 160, '#2f3033', {}],
  ['arclamp', 'Arc floor lamp', 'lighting', 'arclamp', 40, 120, 200, '#9a9da1', {}],
  ['tablelamp', 'Table lamp', 'lighting', 'lamp', 30, 30, 55, '#c9a46a', { surface: true }],

  ['rugS', 'Rug 120 × 170', 'rugs', 'rug', 170, 120, 1, '#c8b8a2', { pattern: 'border' }],
  ['rugM', 'Rug 160 × 230', 'rugs', 'rug', 230, 160, 1, '#b7a58c', { pattern: 'border' }],
  ['rugL', 'Rug 200 × 300', 'rugs', 'rug', 300, 200, 1, '#a99a86', { pattern: 'weave' }],
  ['rugXL', 'Rug 240 × 340', 'rugs', 'rug', 340, 240, 1, '#9c8f7f', { pattern: 'border' }],
  ['rugRound', 'Round rug 200 cm', 'rugs', 'roundrug', 200, 200, 1, '#c2ab8d', {}],
  ['runner', 'Runner 70 × 200', 'rugs', 'rug', 200, 70, 1, '#c5a977', { pattern: 'stripes' }],
  ['hide', 'Sheepskin', 'rugs', 'roundrug', 90, 60, 2, '#f1ece2', {}],

  ['plantL', 'Large plant', 'decor', 'plant', 60, 60, 170, '#4f7a4a', {}],
  ['plantM', 'Medium plant', 'decor', 'plant', 40, 40, 90, '#5f8b57', {}],
  ['plinth', 'Plinth / pedestal', 'decor', 'cabinet', 40, 40, 100, '#ebe7df', {}],
  ['screen', 'Folding screen', 'decor', 'screen', 150, 30, 170, '#c9b48a', {}],

  ['gardenTable', 'Garden table', 'outdoor', 'roundtable', 100, 100, 72, '#6d6f70', {}],
  ['gardenChair', 'Garden chair', 'outdoor', 'chair', 55, 60, 85, '#6d6f70', {}],
  ['lounger', 'Sun lounger', 'outdoor', 'lounger', 65, 195, 35, '#d6d1c4', {}],
  ['parasol', 'Parasol (base)', 'outdoor', 'parasol', 50, 50, 240, '#e8e1d0', {}],
  ['planter', 'Planter', 'outdoor', 'cabinet', 80, 40, 60, '#59606a', { planter: true }],
  ['bbq', 'Barbecue', 'outdoor', 'appliance', 120, 55, 100, '#2b2d30', {}],
  ['bike', 'Bicycle', 'outdoor', 'bike', 175, 60, 100, '#3d6e9e', {}],
  ['car', 'Car (parking check)', 'outdoor', 'car', 180, 450, 150, '#5d6b78', {}],

  ['radiator', 'Radiator', 'other', 'radiator', 100, 10, 60, '#f2f2f2', {}],
  ['zone', 'Keep-clear zone', 'other', 'zone', 100, 100, 1, '#e0a400', { noCollide: true }],
  ['box', 'Custom box', 'other', 'cabinet', 100, 50, 75, '#b9b3a6', {}],
];

/* The household's own furniture, from orders, photos and receipts.
 * q: source of the size. qty: how many exist. */
const INVENTORY_ROWS = [
  ['my:sofa', 'Cream sofa', 'sofa', 235, 100, 80, '#eadfca', 1, 'Photo', '', 'living'],
  ['my:ikea', 'IKEA HYLTARP sofa', 'sofa', 182, 93, 80, '#b9b3a6', 1, 'Manufacturer', '', 'living'],
  ['my:chair', 'Bouclé chair', 'armchair', 90, 90, 75, '#efe8da', 2, 'Photo', '', 'living'],
  ['my:coffee', 'RH Oslo coffee table', 'table', 183, 91, 40, '#8b6a49', 1, 'Order', '', 'living', { low: true }],
  ['my:console', 'RH Oslo media console', 'media', 203, 46, 75, '#4b3a2f', 1, 'Mixed', 'Width from order; 46 cm depth is a placeholder; ~75 cm height estimated from photo.', 'living'],
  ['my:side', 'Dark / Zara side table', 'roundtable', 50, 50, 55, '#3a3330', 2, 'Mixed', 'Treat the photographed pair as the Zara pair until checked; no double count.', 'living', { low: true, small: true }],
  ['my:book', 'Open bookcase', 'bookcase', 170, 38, 180, '#7a5a3c', 1, 'Photo', '', 'storage'],
  ['my:cab', 'Tall cabinet', 'wardrobe', 110, 45, 175, '#5a4a3e', 1, 'Photo', 'Height ~175 cm; check entry and ceiling.', 'storage'],
  ['my:dine', 'Dining table', 'table', 190, 95, 75, '#a47b52', 1, 'Photo', '', 'dining'],
  ['my:dchair', 'Woven dining chair', 'chair', 55, 55, 80, '#bd9560', 3, 'Photo', '', 'dining', { woven: true }],
  ['my:dbench', 'Timber dining bench', 'bench', 150, 38, 45, '#b08558', 1, 'Photo', '', 'dining'],
  ['my:zbench', 'Zara metal/wood bench', 'bench', 100, 36, 45, '#6d6f70', 2, 'Provisional', 'Receipt 100 × 60 × 36, axes not labelled; 36 cm assumed depth.', 'dining', { slats: '#b48c5c' }],
  ['my:desk', 'Zara office desk', 'desk', 171, 80, 75, '#a8794c', 1, 'Provisional', 'Receipt 171 × 75 × 80, axes not labelled; assumed 80 cm depth.', 'office'],
  ['my:stool', 'Wayfair bar stool', 'stool', 48, 48, 76, '#37383a', 4, 'Placeholder', 'Order size 76.2 cm is likely the seat height; footprint not verified.', 'dining'],
  ['my:trolley', 'Wayfair kitchen trolley', 'trolley', 75, 40, 85, '#7e6b53', 1, 'Placeholder', 'No footprint in the order.', 'kitchen'],
  ['my:ottom', 'IKEA EKTORP footstool', 'ottoman', 82, 62, 44, '#d7cfc0', 2, 'Manufacturer', '', 'living'],
  ['my:bed', 'Upholstered bed', 'bed', 190, 215, 105, '#d8d5ce', 1, 'Photo', 'Headboard ~105 cm; measure frame and mattress separately.', 'bedroom'],
  ['my:bbench', 'Upholstered end-of-bed bench', 'bench', 165, 45, 45, '#8d877c', 1, 'Photo', '', 'bedroom', { soft: true }],
  ['my:night', 'Zara oak bedside table', 'nightstand', 49, 37, 53, '#b99468', 2, 'Provisional', 'Receipt 49 × 53 × 37, axes not labelled; 37 cm assumed depth.', 'bedroom'],
  ['my:futon', 'Futon (folded)', 'ottoman', 140, 85, 40, '#7a8a96', 2, 'Placeholder', 'Storage email only; measure in both configurations.', 'bedroom', { futon: true }],
  ['my:rust', 'Rust-striped dining rug', 'rug', 350, 280, 1, '#b3603a', 1, 'Photo', '', 'rugs', { pattern: 'rust' }],
  ['my:taupe', 'Taupe sitting-room rug', 'rug', 350, 280, 1, '#c8b8a2', 1, 'Photo', '', 'rugs', { pattern: 'border' }],
  ['my:zrug', 'Zara cotton-jute rug', 'rug', 300, 200, 1, '#c9ab78', 1, 'Order', '', 'rugs', { pattern: 'weave' }],
  ['my:red', 'H&M fringed rug', 'rug', 200, 140, 1, '#a8302d', 1, 'Order', 'Second order excluded: return registered, refund unconfirmed.', 'rugs', { pattern: 'fringe' }],
  ['my:runner', 'ARKET jute-wool runner', 'rug', 185, 70, 1, '#c5a977', 2, 'Order', 'Do not count the hallway photo as a third runner.', 'rugs', { pattern: 'stripes' }],
  ['my:dhaka', 'Dhaka jute rug', 'rug', 160, 90, 1, '#cdb98f', 1, 'Placeholder', 'Price confirmed; variant and size missing.', 'rugs', { pattern: 'weave' }],
  ['my:floorlamp', 'Zara floor lamp', 'lamp', 30, 30, 160, '#2f3033', 4, 'Placeholder', 'Two metal LED and two adjustable lamps; verify bases.', 'lighting'],
  /* Added from the December photo set: sizes estimated from sockets, skirting and doors (±10–15%). */
  ['my:moonconsole', 'Walnut half-moon console', 'console', 140, 30, 80, '#5a3f2b', 1, 'Photo', 'Hallway console with half-moon cut-out base.', 'storage'],
  ['my:slabconsole', 'Slab-leg wood console', 'console', 140, 40, 78, '#8a5a34', 1, 'Photo', 'Solid wood, three slab legs.', 'storage'],
  ['my:trestle', 'Rustic trestle console', 'console', 150, 40, 78, '#7a5230', 1, 'Photo', 'A-frame base with low stretcher.', 'storage'],
  ['my:boxshelf', 'Modular walnut box shelving', 'bookcase', 290, 35, 80, '#6b4a30', 1, 'Photo', 'Six open boxes, two high; overall run estimated.', 'storage'],
  ['my:roundtable', 'Round walnut pedestal table', 'roundtable', 120, 120, 75, '#5e432e', 1, 'Photo', 'Fluted pedestal base.', 'dining'],
  ['my:tubchair', 'Rust velvet tub chair', 'armchair', 55, 55, 75, '#9a5a2a', 1, 'Photo', '', 'dining'],
  ['my:lounge', 'Cream lounge chair, oak frame', 'armchair', 70, 80, 75, '#e2d8c4', 1, 'Photo', '', 'living'],
  ['my:taupesofa', 'Taupe linen sofa', 'sofa', 230, 100, 80, '#8f877a', 1, 'Photo', 'Loose linen cover.', 'living', { seats: 3 }],
  ['my:nest', 'Nesting side tables', 'table', 50, 40, 55, '#6e4f36', 1, 'Photo', 'Set of two; footprint of the larger table.', 'living', { low: true, small: true }],
  ['my:plaster', 'Plaster sculptural side table', 'cabinet', 35, 30, 50, '#e6dfd0', 1, 'Photo', '', 'living'],
  ['my:magrack', 'Woven leather magazine rack', 'cabinet', 40, 25, 45, '#9c7650', 1, 'Photo', '', 'living'],
  ['my:pouffe', 'Velvet studded pouffe', 'roundottoman', 45, 45, 45, '#2e2b33', 2, 'Photo', '', 'living'],
  ['my:sagebench', 'Sage upholstered bench', 'bench', 150, 45, 45, '#7d8676', 1, 'Photo', 'Seen under the stairs.', 'living', { soft: true }],
  ['my:roundrug', 'Round seagrass rug', 'roundrug', 200, 200, 1, '#a88a5c', 1, 'Photo', 'Cream bound edge.', 'rugs'],
  ['my:ebike', 'E-bike', 'bike', 180, 60, 105, '#2b2d30', 1, 'Photo', 'Kept indoors; check hallway clearance.', 'outdoor'],
];

/* [status class, full text, short text for the library cards] */
const SOURCE_INFO = {
  Order: ['verified', 'From order', 'From order'], Manufacturer: ['verified', 'Manufacturer spec', 'Maker spec'],
  Photo: ['estimate', 'Estimated from photo', 'Estimated'], Mixed: ['estimate', 'Partly confirmed', 'Partial'],
  Provisional: ['check', 'Receipt, axes unclear', 'Axes unclear'], Placeholder: ['check', 'Placeholder size', 'Placeholder'],
  Measured: ['verified', 'Measured by you', 'Measured'],
};

/* How much space each shape needs to be usable (cm, in front unless noted). */
const CLEARANCE = {
  sofa: 40, sectional: 40, chaise: 40, armchair: 40, bed: 60, bunk: 60, wardrobe: 70, cabinet: 60,
  bookcase: 60, media: 50, desk: 75, cornerdesk: 75, piano: 80, appliance: 90, nightstand: 0,
  dresser: 70, fireplace: 60, console: 40, trolley: 40, bath: 60, car: 60, lounger: 40,
};

/* Starting layout: [inventory id, floor index, x px, y px, rotation] in the agent
 * drawing's pixel space (converted to centimetres when the plan loads). */
const START_LAYOUT = [
  ['my:dine', 0, 351, 522, 90], ['my:dchair', 0, 292, 480, 0], ['my:dchair', 0, 292, 532, 0], ['my:dbench', 0, 410, 512, 90],
  ['my:book', 1, 678, 802, 270], ['my:sofa', 1, 890, 1112, 90], ['my:coffee', 1, 803, 1110, 90], ['my:taupe', 1, 796, 1113, 90],
  ['my:chair', 1, 746, 1224, 180], ['my:chair', 1, 744, 994, 0], ['my:side', 1, 898, 1207, 0],
  ['my:bed', 2, 1287, 1161, 180], ['my:bbench', 2, 1287, 1067, 0], ['my:night', 2, 1200, 1207, 180], ['my:night', 2, 1374, 1207, 180],
  ['my:desk', 3, 1686, 728, 0], ['my:zrug', 0, 344, 1155, 0], ['my:red', 3, 1710, 1064, 90], ['my:cab', 0, 420, 1192, 90],
];

/* The written guidance from the first version, pinned where it applies. */
const START_NOTES = [
  [1, 760, 1060, 'keep', 'Keep: the cream sofa faces into the room, with the Oslo table lengthwise and the chairs at opposite ends. One side table is in the main group; the second is optional.'],
  [1, 770, 1160, 'compromise', 'Compromise: the 183 × 91 cm Oslo works better parallel to the sofa. The starting footprint gives roughly a 40 cm sofa-to-table gap. Check the fireplace projection and the walking line from the entrance before keeping both chairs.'],
  [1, 700, 880, 'unplaced', 'Leave unplaced: the 203 cm media console. Wait until there is a clear wall run, plug position and skirting depth; don\'t force it onto the fireplace wall.'],
  [2, 1287, 1120, 'keep', 'Keep: put the 190 × 215 cm bed against the front window wall only if the headboard clears the sill or radiator. If the sill is low, test another wall before the move.'],
  [3, 1640, 770, 'keep', 'Keep: the 171 cm desk suits an office here. Keep wardrobe fronts and the door swing clear.'],
  [0, 300, 470, 'compromise', 'Compromise: use the garden end for dining, not the island aisles. Start with two chairs and the bench; the third chair stays loose. Check the terrace path and the stair door with seats pulled out.'],
  [0, 300, 660, 'unplaced', 'Leave unplaced: the 350 × 280 cm rust rug. 9.84 × 4.09 m is the whole kitchen/dining room including the island and cabinetry; the clear garden-side zone is much smaller.'],
  [0, 300, 1210, 'compromise', 'Compromise: use the Zara jute rug here and test the tall cabinet against the solid right wall. Verify wall length and access down the stairs.'],
  [4, 2120, 860, 'unplaced', 'Stage, don\'t crowd: the second sofa, four bar stools and futons. Check island knee space before assigning stools; measure futons in both configurations.'],
];
