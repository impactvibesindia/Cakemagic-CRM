// Starter menu for `npm run seed`: the CakeMagic price list that the website used to carry.
// Prices are exactly as supplied. Photos are Unsplash placeholders: swap them for your own in the CRM (Website > Products).

export const CATEGORIES = [
  {
    "key": "classic-cakes",
    "name": "Classic Cakes",
    "description": "Timeless flavours, baked fresh",
    "imageUrl": "https://images.unsplash.com/photo-1677840147140-252adb9ca347?auto=format&fit=crop&q=78&w=300&h=300",
    "sortOrder": 10
  },
  {
    "key": "special-cakes",
    "name": "Special Cakes",
    "description": "Showpieces and sweet surprises",
    "imageUrl": "https://images.unsplash.com/photo-1600653155864-88227b5b64b0?auto=format&fit=crop&q=78&w=300&h=300",
    "sortOrder": 20
  },
  {
    "key": "designer-cakes",
    "name": "Designer Cakes",
    "description": "Hand-finished edible art",
    "imageUrl": "https://images.unsplash.com/photo-1562777717-dc6984f65a63?auto=format&fit=crop&q=78&w=300&h=300",
    "sortOrder": 30
  },
  {
    "key": "desserts",
    "name": "Desserts",
    "description": "Single-serve treats",
    "imageUrl": "https://images.unsplash.com/photo-1617305855058-336d24456869?auto=format&fit=crop&q=78&w=300&h=300",
    "sortOrder": 40
  }
];

export const PRODUCTS = [
  {
    "name": "Vanilla Cakes",
    "category": "classic-cakes",
    "description": "A classic white cream cake, gently flavoured with vanilla and finished with an elegant, minimal decoration.",
    "imageUrl": "https://images.unsplash.com/photo-1774119726848-4bb9b2ec53c0?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 10,
    "showOnWebsite": true,
    "unit": "piece",
    "minWeightKg": 0,
    "price": 350
  },
  {
    "name": "Butterscotch",
    "category": "classic-cakes",
    "description": "A cream cake with golden caramel notes and crunchy butterscotch for a buttery, toffee-sweet bite.",
    "imageUrl": "https://images.unsplash.com/photo-1542826438-bd32f43d626f?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 20,
    "showOnWebsite": true,
    "unit": "piece",
    "minWeightKg": 0,
    "price": 550
  },
  {
    "name": "Strawberry Cake",
    "category": "classic-cakes",
    "description": "A pink and white cream cake crowned with strawberries — light, fruity and pretty on every table.",
    "imageUrl": "https://images.unsplash.com/photo-1677840147140-252adb9ca347?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 30,
    "showOnWebsite": true,
    "unit": "piece",
    "minWeightKg": 0,
    "price": 400
  },
  {
    "name": "Pineapple Cake",
    "category": "classic-cakes",
    "description": "A sunny classic: soft sponge and cream with bright pineapple flavour and cheerful piped decoration.",
    "imageUrl": "https://images.unsplash.com/photo-1628505048571-327399c9324c?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 40,
    "showOnWebsite": true,
    "unit": "piece",
    "minWeightKg": 0,
    "price": 400
  },
  {
    "name": "Black Current Cake",
    "category": "classic-cakes",
    "description": "A cream cake with the deep, tangy-sweet flavour of black currant and a rich purple finish.",
    "imageUrl": "https://images.unsplash.com/photo-1653469742883-c47111ae3bc4?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 50,
    "showOnWebsite": true,
    "unit": "piece",
    "minWeightKg": 0,
    "price": 400
  },
  {
    "name": "Black Forest Cake",
    "category": "classic-cakes",
    "description": "Chocolate sponge, whipped cream and cherries, finished with chocolate shavings — the timeless favourite.",
    "imageUrl": "https://images.unsplash.com/photo-1606890737304-57a1ca8a5b62?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 60,
    "showOnWebsite": true,
    "unit": "piece",
    "minWeightKg": 0,
    "price": 400
  },
  {
    "name": "Almond Cake",
    "category": "classic-cakes",
    "description": "A nutty, golden cake generously topped with almond flakes.",
    "imageUrl": "https://images.unsplash.com/photo-1574344069030-b2926f1b3d06?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 70,
    "showOnWebsite": true,
    "unit": "piece",
    "minWeightKg": 0,
    "price": 400
  },
  {
    "name": "Red Velvet Cake",
    "category": "classic-cakes",
    "description": "A rich red sponge paired with smooth white cream — elegant, velvety and made for celebrating.",
    "imageUrl": "https://images.unsplash.com/photo-1586788680434-30d324b2d46f?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [
      "Valentines Specials",
      "Anniversary Cakes"
    ],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 80,
    "showOnWebsite": true,
    "unit": "piece",
    "minWeightKg": 0,
    "price": 500
  },
  {
    "name": "Belgium Chocolate",
    "category": "classic-cakes",
    "description": "A premium dark chocolate cake for true chocolate lovers — deep, glossy and indulgent.",
    "imageUrl": "https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 90,
    "showOnWebsite": true,
    "unit": "piece",
    "minWeightKg": 0,
    "price": 550
  },
  {
    "name": "Mixed Berry",
    "category": "classic-cakes",
    "description": "Layers of sponge and cream topped with a medley of berries for a fresh, fruity finish.",
    "imageUrl": "https://images.unsplash.com/photo-1778447964490-8e52582f081c?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 100,
    "showOnWebsite": true,
    "unit": "piece",
    "minWeightKg": 0,
    "price": 550
  },
  {
    "name": "White Forest Cake",
    "category": "classic-cakes",
    "description": "A light cream cake finished with white chocolate flakes, cream swirls and cherries.",
    "imageUrl": "https://images.unsplash.com/photo-1692623615620-b48b8dba0fc8?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 110,
    "showOnWebsite": true,
    "unit": "piece",
    "minWeightKg": 0,
    "price": 400
  },
  {
    "name": "Chocolate Lava Cake",
    "category": "desserts",
    "description": "A rich chocolate dessert with a warm, flowing chocolate centre.",
    "imageUrl": "https://images.unsplash.com/photo-1617305855058-336d24456869?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 120,
    "showOnWebsite": true,
    "unit": "piece",
    "minWeightKg": 0,
    "price": 60
  },
  {
    "name": "Cake 6",
    "category": "special-cakes",
    "description": "A half-kilo celebration cake, beautifully finished and ready for your special moment.",
    "imageUrl": "https://images.unsplash.com/photo-1584982890941-b788ae5a54df?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [
      "Pastry or Cool Cake (500 g)"
    ],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 130,
    "showOnWebsite": true,
    "unit": "kg",
    "minWeightKg": 0.5,
    "variants": [
      {
        "label": "500 g",
        "weightKg": 0.5,
        "price": 600
      }
    ],
    "price": 600
  },
  {
    "name": "Fire Cake",
    "category": "special-cakes",
    "description": "A dramatic showpiece cake with a spectacular presentation — made to be the moment everyone remembers.",
    "imageUrl": "https://images.unsplash.com/photo-1577998474517-7eeeed4e448a?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [
      "Trending Cakes",
      "Fancy Cakes"
    ],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": true,
    "sortOrder": 140,
    "showOnWebsite": true,
    "unit": "piece",
    "minWeightKg": 0,
    "price": 1200
  },
  {
    "name": "Rainbow Cake",
    "category": "special-cakes",
    "description": "Colourful rainbow layers under smooth cream — a joyful celebration of colour in every slice.",
    "imageUrl": "https://images.unsplash.com/photo-1600653155864-88227b5b64b0?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [
      "Trending Cakes",
      "Theme Cakes for Kids"
    ],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": true,
    "sortOrder": 150,
    "showOnWebsite": true,
    "unit": "kg",
    "minWeightKg": 1.5,
    "variants": [
      {
        "label": "1.5 kg",
        "weightKg": 1.5,
        "price": 1500
      }
    ],
    "price": 1500
  },
  {
    "name": "Rainbow",
    "category": "desserts",
    "description": "A bright, colourful rainbow treat for a quick sweet moment.",
    "imageUrl": "https://images.unsplash.com/photo-1680988087088-9afa97af9170?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 160,
    "showOnWebsite": true,
    "unit": "piece",
    "minWeightKg": 0,
    "price": 80
  },
  {
    "name": "Chocolate",
    "category": "desserts",
    "description": "A rich chocolate treat for whenever the craving strikes.",
    "imageUrl": "https://images.unsplash.com/photo-1621868402792-a5c9fa6866a3?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 170,
    "showOnWebsite": true,
    "unit": "piece",
    "minWeightKg": 0,
    "price": 60
  },
  {
    "name": "Design1",
    "category": "designer-cakes",
    "description": "A signature designer cake from our studio, available as a petite 250 g cake or a grand 1.5 kg showpiece.",
    "imageUrl": "https://images.unsplash.com/photo-1623820480456-fbac3e0f8681?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [
      "Fancy Cakes"
    ],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": true,
    "sortOrder": 180,
    "showOnWebsite": true,
    "unit": "kg",
    "minWeightKg": 0.25,
    "variants": [
      {
        "label": "250 g",
        "weightKg": 0.25,
        "price": 300
      },
      {
        "label": "1.5 kg",
        "weightKg": 1.5,
        "price": 1650
      }
    ],
    "price": 300
  },
  {
    "name": "Wedding Cake",
    "category": "special-cakes",
    "description": "An elegant multi-tier wedding cake, designed to be the centrepiece of your celebration.",
    "imageUrl": "https://images.unsplash.com/photo-1623428454614-abaf00244e52?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [
      "Wedding Cakes"
    ],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": true,
    "sortOrder": 190,
    "showOnWebsite": true,
    "unit": "kg",
    "minWeightKg": 4,
    "variants": [
      {
        "label": "4 kg",
        "weightKg": 4,
        "price": 3500
      }
    ],
    "price": 3500
  },
  {
    "name": "Bomb Cake",
    "category": "special-cakes",
    "description": "A beautiful piñata-style chocolate cake that keeps a sweet surprise waiting inside.",
    "imageUrl": "https://images.unsplash.com/photo-1777483997157-37b34fefce3b?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [
      "Trending Cakes"
    ],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": true,
    "sortOrder": 200,
    "showOnWebsite": true,
    "unit": "kg",
    "minWeightKg": 0.5,
    "variants": [
      {
        "label": "500 g",
        "weightKg": 0.5,
        "price": 1500
      }
    ],
    "price": 1500
  },
  {
    "name": "1kg Cake",
    "category": "special-cakes",
    "description": "A one-kilo celebration cake, ready to share with family and friends.",
    "imageUrl": "https://images.unsplash.com/photo-1551489186-e9a8fa75c425?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [
      "Pastry or Cool Cakes (1000 g)"
    ],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 210,
    "showOnWebsite": true,
    "unit": "kg",
    "minWeightKg": 1,
    "variants": [
      {
        "label": "1 kg",
        "weightKg": 1,
        "price": 1000
      }
    ],
    "price": 1000
  },
  {
    "name": "Design5",
    "category": "designer-cakes",
    "description": "A graceful designer cake with sculpted decorative details, finished by hand.",
    "imageUrl": "https://images.unsplash.com/photo-1694496982831-d798852631da?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [
      "Fancy Cakes"
    ],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 220,
    "showOnWebsite": true,
    "unit": "kg",
    "minWeightKg": 0.5,
    "variants": [
      {
        "label": "500 g",
        "weightKg": 0.5,
        "price": 600
      }
    ],
    "price": 600
  },
  {
    "name": "Design2",
    "category": "designer-cakes",
    "description": "A petite designer cake with bold, hand-piped decoration.",
    "imageUrl": "https://images.unsplash.com/photo-1621303836633-baaf78d83712?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [
      "Fancy Cakes"
    ],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 230,
    "showOnWebsite": true,
    "unit": "kg",
    "minWeightKg": 0.25,
    "variants": [
      {
        "label": "250 g",
        "weightKg": 0.25,
        "price": 300
      }
    ],
    "price": 300
  },
  {
    "name": "Design3",
    "category": "designer-cakes",
    "description": "A petite designer cake with playful colour and piped detailing.",
    "imageUrl": "https://images.unsplash.com/photo-1604413191066-4dd20bedf486?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [
      "Fancy Cakes"
    ],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 240,
    "showOnWebsite": true,
    "unit": "kg",
    "minWeightKg": 0.25,
    "variants": [
      {
        "label": "250 g",
        "weightKg": 0.25,
        "price": 300
      }
    ],
    "price": 300
  },
  {
    "name": "Design4",
    "category": "designer-cakes",
    "description": "A designer cake with sculpted fondant decoration and delicate finishing touches.",
    "imageUrl": "https://images.unsplash.com/photo-1695904255987-bf40790aca58?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [
      "Fancy Cakes"
    ],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 250,
    "showOnWebsite": true,
    "unit": "kg",
    "minWeightKg": 0.5,
    "variants": [
      {
        "label": "500 g",
        "weightKg": 0.5,
        "price": 600
      }
    ],
    "price": 600
  },
  {
    "name": "Design6",
    "category": "designer-cakes",
    "description": "A charming designer cake with decorative toppers and a soft, celebratory palette.",
    "imageUrl": "https://images.unsplash.com/photo-1673417284575-cb29c8631125?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [
      "Fancy Cakes"
    ],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 260,
    "showOnWebsite": true,
    "unit": "kg",
    "minWeightKg": 0.5,
    "variants": [
      {
        "label": "500 g",
        "weightKg": 0.5,
        "price": 650
      }
    ],
    "price": 650
  },
  {
    "name": "Design7",
    "category": "designer-cakes",
    "description": "A couture designer cake with hand-piped florals and artistic detailing.",
    "imageUrl": "https://images.unsplash.com/photo-1562777717-dc6984f65a63?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [
      "Fancy Cakes"
    ],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 270,
    "showOnWebsite": true,
    "unit": "kg",
    "minWeightKg": 1,
    "variants": [
      {
        "label": "1 kg",
        "weightKg": 1,
        "price": 1200
      }
    ],
    "price": 1200
  },
  {
    "name": "Design8",
    "category": "designer-cakes",
    "description": "A designer cake with a glossy drip and an artful crown of decorations.",
    "imageUrl": "https://images.unsplash.com/photo-1627834377411-8da5f4f09de8?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [
      "Fancy Cakes"
    ],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 280,
    "showOnWebsite": true,
    "unit": "kg",
    "minWeightKg": 1,
    "variants": [
      {
        "label": "1 kg",
        "weightKg": 1,
        "price": 1000
      }
    ],
    "price": 1000
  },
  {
    "name": "Design9",
    "category": "designer-cakes",
    "description": "A pastel designer cake with layered decorative details and a dreamy finish.",
    "imageUrl": "https://images.unsplash.com/photo-1562440499-64c9a111f713?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [
      "Fancy Cakes"
    ],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 290,
    "showOnWebsite": true,
    "unit": "kg",
    "minWeightKg": 1,
    "variants": [
      {
        "label": "1 kg",
        "weightKg": 1,
        "price": 1000
      }
    ],
    "price": 1000
  },
  {
    "name": "Design10 – Half Pinata Cake",
    "category": "designer-cakes",
    "description": "A half piñata designer cake — part cake, part surprise, all celebration.",
    "imageUrl": "https://images.unsplash.com/photo-1626079450905-169c3d3b7f50?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [
      "Trending Cakes",
      "Theme Cakes for Kids",
      "Fancy Cakes"
    ],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": true,
    "sortOrder": 300,
    "showOnWebsite": true,
    "unit": "piece",
    "minWeightKg": 0,
    "price": 850
  },
  {
    "name": "Design11",
    "category": "designer-cakes",
    "description": "A grand 2 kg designer cake with sculpted decoration, made for big celebrations.",
    "imageUrl": "https://images.unsplash.com/photo-1561702856-b4ec96854ed8?auto=format&fit=crop&q=78&w=600&h=600",
    "tags": [
      "Fancy Cakes"
    ],
    "egglessAvailable": true,
    "egglessExtra": 0,
    "bestseller": false,
    "sortOrder": 310,
    "showOnWebsite": true,
    "unit": "kg",
    "minWeightKg": 2,
    "variants": [
      {
        "label": "2 kg",
        "weightKg": 2,
        "price": 2000
      }
    ],
    "price": 2000
  }
];
