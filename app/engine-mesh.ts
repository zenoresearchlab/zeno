import * as THREE from "three";

export type EngineLayer = "input" | "policy" | "output";
type Point = [number, number];
type Position = [number, number, number];

const ink = 0x40453d;
const detail = 0x93978a;
const silver = 0xe2e4d7;
const ivory = 0xfafaf3;
const gold = 0xffda29;
const ochre = 0xbf941f;
const source: Point = [-2.65, .66];
const destination: Point = [2.65, -.66];

function chamfer(width: number, depth: number, cut: number): Point[] {
  const x = width / 2;
  const z = depth / 2;
  return [
    [-x + cut, -z], [x - cut, -z], [x, -z + cut], [x, z - cut],
    [x - cut, z], [-x + cut, z], [-x, z - cut], [-x, -z + cut],
  ];
}

function circle(radius: number, x = 0, z = 0): Point[] {
  return Array.from({ length: 48 }, (_, i) => {
    const angle = i * Math.PI / 24;
    return [x + radius * Math.cos(angle), z + radius * Math.sin(angle)];
  });
}

function atHeight(points: Point[], y: number): Position[] {
  return points.map(([x, z]) => [x, y, z]);
}

// Each moving part is one surface mesh and one line pass, including all its engravings.
class Drawing {
  private vertices: number[] = [];
  private colors: number[] = [];
  private lines: number[] = [];
  private lineColors: number[] = [];

  path(points: Position[], color = detail, close = false) {
    const tint = new THREE.Color(color);
    for (let i = 0; i < points.length - (close ? 0 : 1); i++) {
      this.lines.push(...points[i], ...points[(i + 1) % points.length]);
      this.lineColors.push(tint.r, tint.g, tint.b, tint.r, tint.g, tint.b);
    }
  }

  lid(points: Point[], y: number, color = detail, close = false) {
    this.path(atHeight(points, y), color, close);
  }

  prism(outline: Point[], base: number, height: number, face: number, wall: number, edge = ink) {
    const top = atHeight(outline, base + height);
    const bottom = atHeight(outline, base);
    const fill = new THREE.Color(face);
    const side = new THREE.Color(wall);
    const triangle = (a: Position, b: Position, c: Position, tint: THREE.Color) => {
      this.vertices.push(...a, ...b, ...c);
      for (let i = 0; i < 3; i++) this.colors.push(tint.r, tint.g, tint.b);
    };

    const faces = THREE.ShapeUtils.triangulateShape(outline.map(([x, z]) => new THREE.Vector2(x, z)), []);
    for (const [a, b, c] of faces) {
      triangle(top[a], top[c], top[b], fill);
      triangle(bottom[a], bottom[b], bottom[c], side);
    }
    for (let i = 0; i < outline.length; i++) {
      const next = (i + 1) % outline.length;
      triangle(bottom[i], top[next], top[i], side);
      triangle(bottom[i], bottom[next], top[next], side);
      if (outline.length <= 12) this.path([bottom[i], top[i]], edge);
    }
    this.path(top, edge, true);
    this.path(bottom, edge, true);
  }

  build() {
    const group = new THREE.Group();
    const geometry = (positions: number[], colors: number[]) => {
      const buffer = new THREE.BufferGeometry();
      buffer.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      buffer.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      return buffer;
    };
    if (this.vertices.length) {
      group.add(new THREE.Mesh(geometry(this.vertices, this.colors), new THREE.MeshBasicMaterial({
        vertexColors: true, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
      })));
    }
    if (this.lines.length) {
      group.add(new THREE.LineSegments(geometry(this.lines, this.lineColors),
        new THREE.LineBasicMaterial({ vertexColors: true })));
    }
    return group;
  }
}

function makeTerminal(isSource: boolean) {
  const draft = new Drawing();
  const highlight = new Drawing();
  const base = chamfer(1.28, 1.08, .16);
  draft.prism(base, -.36, .11, ivory, silver);
  draft.prism(chamfer(1.04, .86, .1), -.25, .1, silver, 0x878d7f);
  draft.prism(chamfer(1.18, .98, .12), -.15, .12, ivory, silver);

  if (isSource) {
    // Three ledger leaves and a closed seal on the sender's upper face.
    draft.prism(chamfer(1.1, .89, .10), .015, .10, ivory, 0xc7cbbc);
    draft.lid(chamfer(.96, .75, .08), .116, detail, true);
    const card = chamfer(.53, .49, .07);
    draft.prism(card, .117, .055, 0xe0e3d5, silver);
    highlight.prism(card, .118, .057, gold, ochre);
    for (const layer of [draft, highlight]) {
      const y = .18;
      layer.lid([[-.12, -.015], [-.12, -.096], [-.074, -.139], [.074, -.139], [.12, -.096], [.12, -.015]], y, ink);
      layer.lid([[-.15, -.015], [.15, -.015], [.15, .13], [-.15, .13]], y, ink, true);
      layer.lid([[0, .034], [0, .085]], y, ink);
    }
    for (let i = 0; i < 4; i++) {
      const x = -.41 + i * .047;
      draft.lid([[x, .29], [x + .08, .29]], .117, detail);
    }
  } else {
    // The recipient's circular aperture distinguishes disclosure from the sealed input.
    draft.prism(chamfer(.98, .82, .17), -.025, .12, ivory, silver);
    draft.prism(circle(.305), .096, .055, 0xe6e9dc, silver);
    draft.lid(circle(.242), .153, detail, true);
    const keyhole: Point[] = [
      ...Array.from({ length: 25 }, (_, i): Point => {
        const angle = (125 + i * 290 / 24) * Math.PI / 180;
        return [.077 * Math.cos(angle), -.044 + .077 * Math.sin(angle)];
      }),
      [.06, .118], [-.06, .118],
    ];
    draft.prism(keyhole, .167, .009, ink, ink);
    // The permitted total replaces the entire sealed aperture when disclosure is selected.
    highlight.prism(chamfer(.89, .67, .105), .162, .052, gold, ochre);
    const four: Point[] = [
      [-.322, .010], [-.211, -.210], [-.139, -.210], [-.252, .010], [-.137, .010],
      [-.137, -.100], [-.068, -.100], [-.068, .010], [-.026, .010], [-.026, .076],
      [-.068, .076], [-.068, .197], [-.137, .197], [-.137, .076], [-.322, .076],
    ];
    const two: Point[] = [
      [.018, -.146], [.079, -.210], [.252, -.210], [.319, -.143], [.319, -.050],
      [.105, .131], [.319, .131], [.319, .197], [.016, .197], [.016, .116],
      [.249, -.081], [.249, -.119], [.224, -.145], [.108, -.145], [.079, -.115], [.018, -.115],
    ];
    highlight.prism(four, .215, .009, ink, ink);
    highlight.prism(two, .215, .009, ink, ink);
  }

  const assembly = draft.build();
  const selection = highlight.build();
  assembly.add(selection);
  const [x, z] = isSource ? source : destination;
  assembly.position.set(x, 0, z);
  assembly.rotation.y = .24;
  return { assembly, selection };
}

function makeProcessor() {
  const socket = new Drawing();
  socket.prism(chamfer(2.06, 1.75, .31), -.37, .14, ivory, silver);
  socket.prism(chamfer(1.71, 1.43, .22), -.225, .115, 0xc6caba, 0xa2a99a);
  socket.prism(chamfer(1.93, 1.60, .22), -.105, .115, ivory, silver);
  socket.lid(chamfer(1.72, 1.40, .17), .016, detail, true);
  socket.prism(chamfer(1.12, .94, .09), .012, .055, 0xdfe3d4, 0xb0b5a6);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const x = -.38 + i * .125;
      socket.lid([[x, s * .46], [x, s * .52], [x + .055, s * .59], [x + .055, s * .67]], .018);
    }
  }

  const contacts = new Drawing();
  contacts.prism(chamfer(1.44, 1.18, .19), .30, .105, 0xe3bd39, ochre);
  contacts.prism(chamfer(1.82, 1.49, .20), .405, .245, gold, 0xe6b91c);
  contacts.lid(chamfer(1.59, 1.28, .14), .652, ochre, true);
  for (let i = 0; i < 15; i++) {
    const x = -.65 + i * .093;
    contacts.path([[x, .435, .746], [x, .608, .746]], 0x907827);
  }
  for (let i = 0; i < 10; i++) {
    const z = -.43 + i * .093;
    contacts.path([[-.911, .435, z], [-.911, .608, z]], 0x907827);
  }
  // Alignment pins bridge the contacts and cover across the exploded view.
  for (const x of [-.54, .54]) {
    for (const z of [-.38, .38]) {
      contacts.prism(circle(.038, x, z), .65, .23, 0xadb29f, 0xc0c5b4, detail);
    }
  }

  const cover = new Drawing();
  cover.prism(chamfer(1.73, 1.43, .22), .915, .11, 0xb1b8a8, 0x8b9384);
  cover.prism(chamfer(2.02, 1.70, .31), 1.025, .30, ivory, 0xe6e8db);
  cover.lid(chamfer(1.88, 1.56, .26), 1.328, detail, true);
  cover.prism(chamfer(1.23, .99, .13), 1.326, .065, 0xf0f1e6, 0xc6ccbc);
  const mark: Point[] = [
    [-.39, -.27], [.39, -.27], [.39, -.153], [-.16, .138], [.39, .138],
    [.39, .258], [-.39, .258], [-.39, .142], [.15, -.151], [-.39, -.151],
  ];
  cover.prism(mark, 1.392, .032, 0x333b30, ink);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const z = -.32 + i * .085;
      cover.lid([[side * .67, z], [side * .78, z], [side * .84, z + .05]], 1.329);
    }
    for (const x of [-.59, .59]) {
      cover.lid(circle(.026, x, side * .66), 1.329, detail, true);
    }
  }
  for (let i = 0; i < 12; i++) {
    const x = -.53 + i * .095;
    cover.path([[x, 1.10, .852], [x, 1.22, .852]], detail);
  }

  const selected = new Drawing();
  selected.prism(chamfer(1.23, .99, .13), 1.3265, .065, gold, ochre);
  selected.prism(mark, 1.392, .034, ink, ink);
  const base = socket.build();
  const mid = contacts.build();
  const head = cover.build();
  const highlight = selected.build();
  head.add(highlight);
  const assembly = new THREE.Group();
  assembly.rotation.y = .24;
  assembly.add(base, mid, head);
  return { assembly, mid, head, highlight };
}

// Three conductors share the same mitred corners. The moving seal follows the centre trace.
const corridors: Point[][] = [
  [[source[0], source[1]], [-1.79, .66], [-1.37, .24], [-.36, .24]],
  [[.35, -.24], [1.43, -.24], [1.85, -.66], [destination[0], destination[1]]],
];

function offsetPath(path: Point[], distance: number): Point[] {
  const normals = path.slice(1).map(([x, z], i) => {
    const dx = x - path[i][0];
    const dz = z - path[i][1];
    const length = Math.hypot(dx, dz);
    return [-dz / length, dx / length];
  });
  return path.map(([x, z], i) => {
    const a = normals[Math.max(0, i - 1)];
    const b = normals[Math.min(i, normals.length - 1)];
    const factor = distance / (1 + a[0] * b[0] + a[1] * b[1]);
    return [x + factor * (a[0] + b[0]), z + factor * (a[1] + b[1])];
  });
}

function makeRoute(path: Point[]) {
  const rail = new Drawing();
  const rim = [...offsetPath(path, .147), ...offsetPath(path, -.147).reverse()];
  rail.prism(rim, -.29, .08, 0xf0f1e7, silver, detail);
  for (const d of [-.092, 0, .092]) rail.lid(offsetPath(path, d), -.205, d === 0 ? ink : detail);

  const packet = new Drawing();
  packet.prism(chamfer(.29, .17, .055), 0, .135, gold, 0xd9a91c);
  for (const x of [-.069, 0, .069]) packet.lid([[x, -.044], [x, .044]], .137, ink);
  const seal = packet.build();
  const curve = new THREE.CurvePath<THREE.Vector3>();
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    curve.add(new THREE.LineCurve3(new THREE.Vector3(a[0], -.19, a[1]), new THREE.Vector3(b[0], -.19, b[1])));
  }
  return { assembly: rail.build(), seal, curve };
}

export function createEngineMesh() {
  const root = new THREE.Group();
  const sender = makeTerminal(true);
  const receiver = makeTerminal(false);
  const processor = makeProcessor();
  const routes = corridors.map(makeRoute);
  root.add(sender.assembly, receiver.assembly, processor.assembly);
  for (const route of routes) root.add(route.assembly, route.seal);
  const indicators = { input: sender.selection, policy: processor.highlight, output: receiver.selection };
  const tangent = new THREE.Vector3();

  function selectLayer(active: EngineLayer) {
    for (const layer of ["input", "policy", "output"] as const) indicators[layer].visible = layer === active;
  }

  function animate(seconds: number, scroll: number) {
    const wave = Math.sin(seconds * Math.PI / 3.5);
    processor.head.position.y = .07 * wave + scroll * .21;
    processor.mid.position.y = .036 * wave + scroll * .095;
    routes.forEach((route, index) => {
      // Limit the journey to the ports; the tracks continue under the station housings.
      // Stagger departures so a seal is still crossing while the other reaches its port.
      const phase = (seconds / 4.7 + (index === 0 ? .47 : .97)) % 1;
      const progress = .16 + phase * .70;
      route.curve.getPointAt(progress, route.seal.position);
      route.curve.getTangentAt(progress, tangent);
      route.seal.rotation.y = -Math.atan2(tangent.z, tangent.x);
    });
  }

  selectLayer("input");
  animate(0, 0);
  return {
    root,
    selectLayer,
    animate,
    labelPositions: [
      new THREE.Vector3(source[0], -.55, source[1] + .56),
      new THREE.Vector3(0, -.54, 1.07),
      new THREE.Vector3(destination[0], -.55, destination[1] + .56),
    ],
    dispose() {
      root.traverse(object => {
        if (!(object instanceof THREE.Mesh || object instanceof THREE.LineSegments)) return;
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach(material => material.dispose());
      });
    },
  };
}
