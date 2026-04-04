const NAVIGATION_EDGE_POINTS = Object.freeze({
  U1: Object.freeze({ key: 'U1', x: 500, y: 100 }),
  U2: Object.freeze({ key: 'U2', x: 5000, y: 100 }),
  U3: Object.freeze({ key: 'U3', x: 8500, y: 100 }),
  D1: Object.freeze({ key: 'D1', x: 500, y: 8900 }),
  D2: Object.freeze({ key: 'D2', x: 5000, y: 8900 }),
  D3: Object.freeze({ key: 'D3', x: 8500, y: 8900 }),
  R1: Object.freeze({ key: 'R1', x: 8900, y: 500 }),
  R2: Object.freeze({ key: 'R2', x: 8900, y: 5000 }),
  R3: Object.freeze({ key: 'R3', x: 8900, y: 8500 }),
  L1: Object.freeze({ key: 'L1', x: 150, y: 500 }),
  L2: Object.freeze({ key: 'L2', x: 150, y: 5000 }),
  L3: Object.freeze({ key: 'L3', x: 150, y: 8500 }),
})

const NAVIGATION_EDGE_GROUPS = Object.freeze({
  north: Object.freeze([
    NAVIGATION_EDGE_POINTS.U1,
    NAVIGATION_EDGE_POINTS.U2,
    NAVIGATION_EDGE_POINTS.U3,
  ]),
  south: Object.freeze([
    NAVIGATION_EDGE_POINTS.D1,
    NAVIGATION_EDGE_POINTS.D2,
    NAVIGATION_EDGE_POINTS.D3,
  ]),
  east: Object.freeze([
    NAVIGATION_EDGE_POINTS.R1,
    NAVIGATION_EDGE_POINTS.R2,
    NAVIGATION_EDGE_POINTS.R3,
  ]),
  west: Object.freeze([
    NAVIGATION_EDGE_POINTS.L1,
    NAVIGATION_EDGE_POINTS.L2,
    NAVIGATION_EDGE_POINTS.L3,
  ]),
})

module.exports = {
  NAVIGATION_EDGE_POINTS,
  NAVIGATION_EDGE_GROUPS,
}
