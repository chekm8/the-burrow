/** First-floor plan built from the owner's hand sketch; second floor from the owner's CAD. */
export const MAP_PLAN = {
  "canvas": {
    "width": 1067,
    "height": 1067,
    "scale": 40,
    "minX": -13.35,
    "minZ": -13.35
  },
  "floors": {
    "1": {
      "image": "/map/flat-f1.webp"
    },
    "2": {
      "image": "/map/flat-f2.webp"
    }
  },
  "rooms": {
    "porch": {
      "label": "Porch",
      "floor": 1,
      "polygon": [
        {
          "x": 460,
          "y": 90
        },
        {
          "x": 640,
          "y": 90
        },
        {
          "x": 640,
          "y": 190
        },
        {
          "x": 460,
          "y": 190
        }
      ],
      "center": {
        "x": 550,
        "y": 140
      },
      "crop": {
        "x": 460,
        "y": 90,
        "w": 180,
        "h": 120
      }
    },
    "entry": {
      "label": "Foyer",
      "floor": 1,
      "polygon": [
        {
          "x": 400,
          "y": 210
        },
        {
          "x": 620,
          "y": 210
        },
        {
          "x": 620,
          "y": 575
        },
        {
          "x": 400,
          "y": 575
        }
      ],
      "center": {
        "x": 510,
        "y": 392
      },
      "crop": {
        "x": 380,
        "y": 190,
        "w": 280,
        "h": 400
      }
    },
    "living": {
      "label": "Living Room",
      "floor": 1,
      "polygon": [
        {
          "x": 160,
          "y": 210
        },
        {
          "x": 400,
          "y": 210
        },
        {
          "x": 400,
          "y": 575
        },
        {
          "x": 160,
          "y": 575
        }
      ],
      "center": {
        "x": 280,
        "y": 392
      },
      "crop": {
        "x": 140,
        "y": 190,
        "w": 280,
        "h": 420
      }
    },
    "family": {
      "label": "Family Room",
      "floor": 1,
      "polygon": [
        {
          "x": 620,
          "y": 210
        },
        {
          "x": 810,
          "y": 210
        },
        {
          "x": 810,
          "y": 575
        },
        {
          "x": 620,
          "y": 575
        }
      ],
      "center": {
        "x": 715,
        "y": 392
      },
      "crop": {
        "x": 600,
        "y": 190,
        "w": 230,
        "h": 420
      }
    },
    "garage": {
      "label": "Garage",
      "floor": 1,
      "polygon": [
        {
          "x": 810,
          "y": 210
        },
        {
          "x": 980,
          "y": 210
        },
        {
          "x": 980,
          "y": 575
        },
        {
          "x": 810,
          "y": 575
        }
      ],
      "center": {
        "x": 895,
        "y": 392
      },
      "crop": {
        "x": 790,
        "y": 190,
        "w": 210,
        "h": 420
      }
    },
    "kitchen": {
      "label": "Kitchen",
      "floor": 1,
      "polygon": [
        {
          "x": 160,
          "y": 590
        },
        {
          "x": 400,
          "y": 590
        },
        {
          "x": 400,
          "y": 920
        },
        {
          "x": 160,
          "y": 920
        }
      ],
      "center": {
        "x": 280,
        "y": 755
      },
      "crop": {
        "x": 140,
        "y": 570,
        "w": 280,
        "h": 370
      }
    },
    "dining": {
      "label": "Dining Nook",
      "floor": 1,
      "polygon": [
        {
          "x": 400,
          "y": 590
        },
        {
          "x": 620,
          "y": 590
        },
        {
          "x": 620,
          "y": 920
        },
        {
          "x": 400,
          "y": 920
        }
      ],
      "center": {
        "x": 510,
        "y": 755
      },
      "crop": {
        "x": 380,
        "y": 570,
        "w": 260,
        "h": 390
      }
    },
    "laundry-room": {
      "label": "Laundry Room",
      "floor": 1,
      "polygon": [
        {
          "x": 620,
          "y": 590
        },
        {
          "x": 810,
          "y": 590
        },
        {
          "x": 810,
          "y": 760
        },
        {
          "x": 620,
          "y": 760
        }
      ],
      "center": {
        "x": 715,
        "y": 675
      },
      "crop": {
        "x": 600,
        "y": 570,
        "w": 230,
        "h": 210
      }
    },
    "powder-room": {
      "label": "Powder Room",
      "floor": 1,
      "polygon": [
        {
          "x": 620,
          "y": 800
        },
        {
          "x": 810,
          "y": 800
        },
        {
          "x": 810,
          "y": 920
        },
        {
          "x": 620,
          "y": 920
        }
      ],
      "center": {
        "x": 715,
        "y": 860
      },
      "crop": {
        "x": 600,
        "y": 780,
        "w": 230,
        "h": 160
      }
    },
    "back-porch": {
      "label": "Back Porch",
      "floor": 1,
      "polygon": [
        {
          "x": 810,
          "y": 590
        },
        {
          "x": 980,
          "y": 590
        },
        {
          "x": 980,
          "y": 920
        },
        {
          "x": 810,
          "y": 920
        }
      ],
      "center": {
        "x": 895,
        "y": 755
      },
      "crop": {
        "x": 790,
        "y": 570,
        "w": 210,
        "h": 390
      }
    },
    "master": {
      "label": "Master Bedroom",
      "floor": 2,
      "polygon": [
        {"x": 737, "y": 269},
        {"x": 1034, "y": 269},
        {"x": 1034, "y": 788},
        {"x": 737, "y": 788},
      ],
      "center": {"x": 885, "y": 528},
      "crop": {"x": 727, "y": 259, "w": 317, "h": 539}
    },
    "master-bath": {
      "label": "Master Bath",
      "floor": 2,
      "polygon": [
        {"x": 545, "y": 572},
        {"x": 737, "y": 572},
        {"x": 737, "y": 788},
        {"x": 545, "y": 788},
      ],
      "center": {"x": 641, "y": 680},
      "crop": {"x": 535, "y": 562, "w": 212, "h": 236}
    },
    "hallway": {
      "label": "Hallway",
      "floor": 2,
      "polygon": [
        {"x": 33, "y": 500},
        {"x": 545, "y": 500},
        {"x": 545, "y": 572},
        {"x": 33, "y": 572},
      ],
      "center": {"x": 289, "y": 536},
      "crop": {"x": 23, "y": 490, "w": 532, "h": 92}
    },
    "kids-1": {
      "label": "Bedroom",
      "floor": 2,
      "polygon": [
        {"x": 259, "y": 269},
        {"x": 545, "y": 269},
        {"x": 545, "y": 500},
        {"x": 259, "y": 500},
      ],
      "center": {"x": 402, "y": 384},
      "crop": {"x": 249, "y": 259, "w": 306, "h": 251}
    },
    "bath": {
      "label": "Hall Bath",
      "floor": 2,
      "polygon": [
        {"x": 259, "y": 572},
        {"x": 545, "y": 572},
        {"x": 545, "y": 788},
        {"x": 259, "y": 788},
      ],
      "center": {"x": 402, "y": 680},
      "crop": {"x": 249, "y": 562, "w": 306, "h": 236}
    },
    "stairs2": {
      "label": "Stairs",
      "floor": 2,
      "polygon": [
        {"x": 545, "y": 269},
        {"x": 737, "y": 269},
        {"x": 737, "y": 572},
        {"x": 545, "y": 572},
      ],
      "center": {"x": 641, "y": 420},
      "crop": {"x": 535, "y": 259, "w": 212, "h": 323}
    },
    "kids-2": {
      "label": "Bedroom",
      "floor": 2,
      "polygon": [
        {"x": 33, "y": 572},
        {"x": 259, "y": 572},
        {"x": 259, "y": 788},
        {"x": 33, "y": 788},
      ],
      "center": {"x": 146, "y": 680},
      "crop": {"x": 23, "y": 562, "w": 246, "h": 236}
    },
    "office": {
      "label": "Office",
      "floor": 2,
      "polygon": [
        {"x": 33, "y": 269},
        {"x": 259, "y": 269},
        {"x": 259, "y": 500},
        {"x": 33, "y": 500},
      ],
      "center": {"x": 146, "y": 384},
      "crop": {"x": 23, "y": 259, "w": 246, "h": 251}
    }
  },
  "openings": {
    "1": [
      {
        "id": "front_door",
        "kind": "door",
        "x": 0.275,
        "z": -8.6,
        "w": 1.25,
        "yaw": 0,
        "wall": "f1-front-entry"
      },
      {
        "id": "back_gate",
        "kind": "door",
        "x": 11.15,
        "z": 4.775,
        "w": 3.75,
        "yaw": 90,
        "wall": "f1-east-back"
      },
      {
        "id": "garage_overhead",
        "kind": "overhead",
        "x": 11.15,
        "z": -4.85,
        "w": 2.0,
        "yaw": 90,
        "wall": "f1-east-garage-a"
      },
      {
        "id": "living_window_north",
        "kind": "window",
        "x": -6.35,
        "z": -8.1,
        "w": 2.4,
        "yaw": 0,
        "wall": "f1-front-living"
      },
      {
        "id": "family_window_north",
        "kind": "window",
        "x": 4.525,
        "z": -8.1,
        "w": 2.4,
        "yaw": 0,
        "wall": "f1-front-family"
      },
      {
        "id": "dining_bay_window",
        "kind": "window",
        "x": -0.6,
        "z": 9.65,
        "w": 3.0,
        "yaw": 0,
        "wall": "f1-back-dining"
      }
    ],
    "2": [
      {
        "id": "office-door",
        "kind": "door",
        "x": -9.8375,
        "z": -0.8375,
        "w": 1.0,
        "yaw": 0,
        "wall": "f2-hall-north-b"
      },
      {
        "id": "kids-1-door",
        "kind": "door",
        "x": -3.3375,
        "z": -0.8375,
        "w": 1.0,
        "yaw": 0,
        "wall": "f2-hall-north-c"
      },
      {
        "id": "stairs-door",
        "kind": "door",
        "x": 0.2875,
        "z": 0.1625,
        "w": 1.0,
        "yaw": 90,
        "wall": "f2-stairs-west-a"
      },
      {
        "id": "master-door",
        "kind": "door",
        "x": 5.0875,
        "z": -0.3375,
        "w": 1.0,
        "yaw": 90,
        "wall": "f2-master-west-a"
      },
      {
        "id": "master-bath-door",
        "kind": "door",
        "x": 5.0875,
        "z": 2.1625,
        "w": 1.0,
        "yaw": 90,
        "wall": "f2-master-west-b"
      },
      {
        "id": "hall-bath-door",
        "kind": "door",
        "x": -3.3375,
        "z": 0.9625,
        "w": 1.0,
        "yaw": 0,
        "wall": "f2-hall-south-c"
      },
      {
        "id": "office-window-north",
        "kind": "window",
        "x": -9.8375,
        "z": -6.6125,
        "w": 2.4,
        "yaw": 0,
        "wall": "f2-north-house"
      },
      {
        "id": "kids1-window-north",
        "kind": "window",
        "x": -2.8375,
        "z": -6.6125,
        "w": 2.4,
        "yaw": 0,
        "wall": "f2-north-house"
      },
      {
        "id": "master-window-north",
        "kind": "window",
        "x": 8.9125,
        "z": -6.6125,
        "w": 2.6,
        "yaw": 0,
        "wall": "f2-north-house"
      },
      {
        "id": "kids2-window-south",
        "kind": "window",
        "x": -9.5875,
        "z": 6.3625,
        "w": 2.4,
        "yaw": 0,
        "wall": "f2-south-house"
      },
      {
        "id": "hallbath-window-south",
        "kind": "window",
        "x": -3.0875,
        "z": 6.3625,
        "w": 2.4,
        "yaw": 0,
        "wall": "f2-south-house"
      },
      {
        "id": "masterbath-window-south",
        "kind": "window",
        "x": 2.9125,
        "z": 6.3625,
        "w": 1.8,
        "yaw": 0,
        "wall": "f2-south-house"
      },
      {
        "id": "master-window-south",
        "kind": "window",
        "x": 10.0375,
        "z": 6.3625,
        "w": 2.6,
        "yaw": 0,
        "wall": "f2-south-house"
      },
      {
        "id": "master-window-east",
        "kind": "window",
        "x": 12.5125,
        "z": -0.8375,
        "w": 2.6,
        "yaw": 90,
        "wall": "f2-east-house"
      }
    ]
  },
  "furniture": {
    "1": [
      {
        "id": "kitchen-l-counter",
        "kind": "l-counter",
        "x": -8.7,
        "z": 6.7,
        "w": 0.8,
        "d": 4.8,
        "westWidth": 0.8,
        "southDepth": 0.8,
        "stoveX": -7.6,
        "stoveZ": 6.7
      },
      {
        "id": "kitchen-island",
        "kind": "island",
        "x": -5.8,
        "z": 5.2,
        "w": 2.0,
        "d": 1.0
      },
      {
        "id": "fridge",
        "kind": "fridge",
        "x": -9.0,
        "z": 8.6,
        "w": 0.9,
        "d": 0.85
      },
      {
        "id": "coffee-nook-table",
        "kind": "roundtable",
        "x": -9.0,
        "z": 2.0,
        "w": 1.2,
        "d": 1.2,
        "tableDiameter": 0.6,
        "seats": 2
      },
      {
        "id": "coffee-nook-chair-a",
        "kind": "chair",
        "x": -9.2,
        "z": 2.0,
        "w": 0.6,
        "d": 0.6
      },
      {
        "id": "coffee-nook-chair-b",
        "kind": "chair",
        "x": -8.5,
        "z": 2.0,
        "w": 0.6,
        "d": 0.6
      },
      {
        "id": "dining",
        "kind": "roundtable",
        "x": -0.6,
        "z": 5.6,
        "w": 2.2,
        "d": 2.2,
        "tableDiameter": 1.5,
        "seats": 8
      },
      {
        "id": "living-sofa",
        "kind": "sofa",
        "x": -9.1,
        "z": -4.6,
        "w": 0.8,
        "d": 5.0
      },
      {
        "id": "living-coffee-table",
        "kind": "table",
        "x": -5.1,
        "z": -3.85,
        "w": 1.5,
        "d": 1.5
      },
      {
        "id": "bookcase",
        "kind": "bookcase",
        "x": 3.4,
        "z": -5.35,
        "w": 1.6,
        "d": 3.6,
        "yaw": -90,
        "tvWidth": 1.5
      },
      {
        "id": "family-sofa",
        "kind": "sofa",
        "x": 6.35,
        "z": -4.6,
        "w": 0.8,
        "d": 5.0
      },
      {
        "id": "garage-shelf",
        "kind": "shelf",
        "x": 7.65,
        "z": -3.85,
        "w": 1.0,
        "d": 4.0
      },
      {
        "id": "laundry-washer",
        "kind": "washer",
        "x": 6.05,
        "z": 2.65,
        "w": 0.75,
        "d": 0.75
      },
      {
        "id": "laundry-dryer",
        "kind": "dryer",
        "x": 5.25,
        "z": 2.65,
        "w": 0.75,
        "d": 0.75
      },
      {
        "id": "powder-toilet",
        "kind": "toilet",
        "x": 6.05,
        "z": 7.9,
        "w": 0.65,
        "d": 0.65
      },
      {
        "id": "powder-sink",
        "kind": "pedestal-sink",
        "x": 6.05,
        "z": 8.9,
        "w": 0.65,
        "d": 0.55
      },
      {
        "id": "back-bench",
        "kind": "bench",
        "x": 9.1,
        "z": 8.5,
        "w": 1.5,
        "d": 0.6
      },
      {
        "id": "entry-bench",
        "kind": "entrybench",
        "x": -2.2,
        "z": -0.2,
        "w": 1.2,
        "d": 0.75
      }
    ],
    "2": [
      {
        "id": "office-desk",
        "kind": "desks",
        "x": -10.3375,
        "z": -2.0875,
        "w": 2.2,
        "d": 0.7
      },
      {
        "id": "office-archive",
        "kind": "archive",
        "x": -8.0875,
        "z": -5.8375,
        "w": 1.8,
        "d": 0.55
      },
      {
        "id": "office-chair",
        "kind": "chair",
        "x": -9.0875,
        "z": -2.0875,
        "w": 0.45,
        "d": 0.45
      },
      {
        "id": "office-closet",
        "kind": "linen-closet",
        "x": -11.8375,
        "z": -5.3375,
        "w": 2.4,
        "d": 0.6,
        "visualYaw": -90
      },
      {
        "id": "kids1-bed-a",
        "kind": "single-bed",
        "x": -5.0875,
        "z": -4.5875,
        "w": 1.9,
        "d": 1.0
      },
      {
        "id": "kids1-bed-b",
        "kind": "metal-daybed",
        "x": -3.0875,
        "z": -4.3375,
        "w": 1.9,
        "d": 1.0
      },
      {
        "id": "kids1-nightstand",
        "kind": "nightstand",
        "x": -5.8375,
        "z": -2.8375,
        "w": 0.5,
        "d": 0.5
      },
      {
        "id": "kids1-toys",
        "kind": "toy-shelf",
        "x": -0.8375,
        "z": -5.8375,
        "w": 1.6,
        "d": 0.5
      },
      {
        "id": "kids1-rocker",
        "kind": "rocking-chair",
        "x": -5.0875,
        "z": -1.5875,
        "w": 0.75,
        "d": 0.75
      },
      {
        "id": "kids1-closet",
        "kind": "linen-closet",
        "x": -3.3375,
        "z": -1.3375,
        "w": 2.4,
        "d": 0.6,
        "visualYaw": -90
      },
      {
        "id": "kids2-bed-a",
        "kind": "single-bed",
        "x": -10.8375,
        "z": 4.1625,
        "w": 1.9,
        "d": 1.0
      },
      {
        "id": "kids2-bed-b",
        "kind": "single-bed",
        "x": -8.3375,
        "z": 4.1625,
        "w": 1.9,
        "d": 1.0
      },
      {
        "id": "kids2-nightstand-a",
        "kind": "nightstand",
        "x": -11.5875,
        "z": 5.4125,
        "w": 0.5,
        "d": 0.5
      },
      {
        "id": "kids2-nightstand-b",
        "kind": "nightstand",
        "x": -7.5875,
        "z": 5.4125,
        "w": 0.5,
        "d": 0.5
      },
      {
        "id": "kids2-desk",
        "kind": "desk",
        "x": -9.8375,
        "z": 5.9125,
        "w": 1.4,
        "d": 0.7
      },
      {
        "id": "kids2-ledges",
        "kind": "display-ledges",
        "x": -7.8375,
        "z": 2.6625,
        "w": 1.8,
        "d": 0.4
      },
      {
        "id": "kids2-closet",
        "kind": "linen-closet",
        "x": -7.8375,
        "z": 5.1625,
        "w": 2.4,
        "d": 0.6,
        "visualYaw": -90
      },
      {
        "id": "master-bed",
        "kind": "double-bed",
        "x": 8.6625,
        "z": -0.3375,
        "w": 2.2,
        "d": 2.15,
        "visualYaw": 90
      },
      {
        "id": "master-nightstand-north",
        "kind": "nightstand",
        "x": 7.1625,
        "z": -1.3375,
        "w": 0.55,
        "d": 0.5
      },
      {
        "id": "master-nightstand-south",
        "kind": "nightstand",
        "x": 10.1625,
        "z": 0.6625,
        "w": 0.55,
        "d": 0.5
      },
      {
        "id": "master-dresser",
        "kind": "dresser-tv",
        "x": 11.6625,
        "z": -2.0875,
        "w": 1.6,
        "d": 0.55
      },
      {
        "id": "master-sofa",
        "kind": "small-sofa",
        "x": 7.9125,
        "z": 2.1625,
        "w": 1.8,
        "d": 0.85
      },
      {
        "id": "master-vanity",
        "kind": "vanity",
        "x": 6.9125,
        "z": 4.8125,
        "w": 1.1,
        "d": 0.55
      },
      {
        "id": "master-bike",
        "kind": "bike",
        "x": 11.6625,
        "z": 0.1625,
        "w": 0.6,
        "d": 1.1
      },
      {
        "id": "master-stool",
        "kind": "chair",
        "x": 7.9125,
        "z": 5.6625,
        "w": 0.45,
        "d": 0.45
      },
      {
        "id": "master-bath-shower",
        "kind": "shower",
        "x": 2.6625,
        "z": 2.6625,
        "w": 1.2,
        "d": 1.2
      },
      {
        "id": "master-bath-toilet",
        "kind": "toilet-phone",
        "x": 4.1625,
        "z": 5.1625,
        "w": 0.65,
        "d": 0.65,
        "visualYaw": -90
      },
      {
        "id": "hall-bath-vanity",
        "kind": "bath-vanity",
        "x": -1.3375,
        "z": 2.6625,
        "w": 1.2,
        "d": 0.55
      },
      {
        "id": "hall-bath-toilet",
        "kind": "toilet",
        "x": -0.8375,
        "z": 5.1625,
        "w": 0.65,
        "d": 0.65
      },
      {
        "id": "hall-bath-tub",
        "kind": "tub",
        "x": -5.3375,
        "z": 4.6625,
        "w": 1.5,
        "d": 0.75
      },
      {
        "id": "hallway-linen",
        "kind": "linen-closet",
        "x": -1.0875,
        "z": 0.0625,
        "w": 2.4,
        "d": 0.6,
        "visualYaw": -90
      },
      {
        "id": "master-closet",
        "kind": "closet",
        "x": 10.4125,
        "z": 4.1625,
        "w": 4.0,
        "d": 3.0
      }
    ]
  },
  "sourceRoomMap": {
    "1": {
      "porch": "porch",
      "entry": "entry",
      "living": "living",
      "family": "family",
      "garage": "garage",
      "kitchen": "kitchen",
      "dining": "dining",
      "laundry-room": "laundry-room",
      "powder-room": "powder-room",
      "back-porch": "back-porch"
    },
    "2": {
      "office": "office",
      "kids-1": "kids-1",
      "master": "master",
      "stairs2": "stairs2",
      "hallway": "hallway",
      "kids-2": "kids-2",
      "bath": "bath",
      "master-bath": "master-bath"
    }
  },
  "garage": {
    "x": 6.9,
    "z": -8.1,
    "w": 4.25,
    "d": 9.125
  },
  "porch": {
    "x": -1.85,
    "z": -11.1,
    "w": 4.5,
    "d": 2.5
  }
} as const;
