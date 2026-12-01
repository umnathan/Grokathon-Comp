/** Stable synthetic ids. Seed and both Grok Comp Bots import these. Do not use cuid() for these rows. */

export const PROV_SYN_LEE = "prov_syn_lee";
export const PROV_SYN_PATEL = "prov_syn_patel";

export const ROOM_SYN_1 = "room_syn_1";
export const ROOM_SYN_2 = "room_syn_2";
export const ROOM_SYN_3 = "room_syn_3";

export const PAT_SYN_ALEX = "pat_syn_alex";
export const PAT_SYN_JORDAN = "pat_syn_jordan";
export const PAT_SYN_SAM = "pat_syn_sam";
export const PAT_SYN_RILEY = "pat_syn_riley";

export const VISIT_SYN_ALEX = "visit_syn_alex";
export const VISIT_SYN_JORDAN = "visit_syn_jordan";
export const VISIT_SYN_SAM = "visit_syn_sam";
export const VISIT_SYN_RILEY = "visit_syn_riley";

export const SEED_IDS = {
  providers: {
    lee: PROV_SYN_LEE,
    patel: PROV_SYN_PATEL,
  },
  rooms: {
    room1: ROOM_SYN_1,
    room2: ROOM_SYN_2,
    room3: ROOM_SYN_3,
  },
  patients: {
    alex: PAT_SYN_ALEX,
    jordan: PAT_SYN_JORDAN,
    sam: PAT_SYN_SAM,
    riley: PAT_SYN_RILEY,
  },
  visits: {
    alex: VISIT_SYN_ALEX,
    jordan: VISIT_SYN_JORDAN,
    sam: VISIT_SYN_SAM,
    riley: VISIT_SYN_RILEY,
  },
} as const;
