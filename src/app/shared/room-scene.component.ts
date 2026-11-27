import { afterNextRender, Component, DestroyRef, ElementRef, inject, viewChild } from '@angular/core';
import type * as THREE from 'three';

/**
 * A real-time 3D living room (three.js, loaded only in the browser when the sign-in page opens):
 * photographed CC0 furniture from Poly Haven (sofa, round table, armchair, shelf, plants), a slatted
 * TV wall with warm LED light, soft shadows and image-based reflections. The furniture drops in one
 * piece after another, the camera sways, dust floats in the light and a small mint "agent" flies
 * around building the room. It pauses when hidden, shows a still finished room for people who prefer
 * reduced motion, and quietly does nothing when WebGL is unavailable.
 */
@Component({
	selector: 'app-room-scene',
	template: `<canvas #canvas class="absolute inset-0 h-full w-full" aria-hidden="true"></canvas>`,
	host: { class: 'pointer-events-none absolute inset-0 block' },
})
export class RoomSceneComponent {
	private readonly _canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

	constructor() {
		const destroyRef = inject(DestroyRef);

		afterNextRender(() => {
			let destroyed = false;
			let dispose: (() => void) | undefined;

			destroyRef.onDestroy(() => {
				destroyed = true;
				dispose?.();
			});

			startScene(this._canvas().nativeElement, () => destroyed)
				.then((stop) => {
					if (destroyed) {
						stop?.();
					} else {
						dispose = stop;
					}
				})
				.catch(() => undefined);
		});
	}
}

const ROOM = 5.2;
const WALL_HEIGHT = 2.8;
const DROP_SECONDS = 0.9;
const RIPPLE_SECONDS = 1.1;
const MODELS = '/models/room';

interface Piece {
	group: THREE.Group;
	/** Seconds after the start before the piece drops in (it also waits until it has loaded). */
	delay: number;
	/** Height the piece comes to rest at (a plant on the table rests higher). */
	restY: number;
	/** Spot on the floor for the landing ripple; absent for things that land on furniture. */
	ripple?: [number, number];
	ready: boolean;
	readyAt: number;
	landed: boolean;
	/** Plants sway a little. */
	sway?: number;
}

async function startScene(canvas: HTMLCanvasElement, isDestroyed: () => boolean): Promise<(() => void) | undefined> {
	const [three, { GLTFLoader }, { RoomEnvironment }, { RoundedBoxGeometry }] = await Promise.all([
		import('three'),
		import('three/examples/jsm/loaders/GLTFLoader.js'),
		import('three/examples/jsm/environments/RoomEnvironment.js'),
		import('three/examples/jsm/geometries/RoundedBoxGeometry.js'),
	]);

	if (isDestroyed()) {
		return undefined;
	}

	const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	let renderer: THREE.WebGLRenderer;

	try {
		renderer = new three.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
	} catch {
		return undefined;
	}

	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
	renderer.setClearColor(0x000000, 0);
	renderer.outputColorSpace = three.SRGBColorSpace;
	renderer.toneMapping = three.ACESFilmicToneMapping;
	renderer.toneMappingExposure = 0.98;
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = three.PCFSoftShadowMap;

	const scene = new three.Scene();
	const camera = new three.PerspectiveCamera(30, 1, 0.5, 60);
	const target = new three.Vector3(2.6, 0.9, 2.6);
	const anisotropy = renderer.capabilities.getMaxAnisotropy();
	const disposables: { dispose: () => void }[] = [];
	const own = <T extends { dispose: () => void }>(item: T): T => {
		disposables.push(item);

		return item;
	};

	// ---------------------------------------------------------------- environment and light
	const pmrem = new three.PMREMGenerator(renderer);

	scene.environment = own(pmrem.fromScene(new RoomEnvironment(), 0.04)).texture;
	scene.environmentIntensity = 0.32;
	pmrem.dispose();

	scene.add(new three.HemisphereLight(0xfff0dc, 0x2b2038, 0.5));

	const key = new three.DirectionalLight(0xffe2bf, 1.85);

	key.position.set(5.8, 6.2, 5.6);
	key.target.position.set(2.6, 0, 2.6);
	key.castShadow = true;
	key.shadow.mapSize.set(2048, 2048);
	key.shadow.camera.left = -4.6;
	key.shadow.camera.right = 4.6;
	key.shadow.camera.top = 4.6;
	key.shadow.camera.bottom = -4.6;
	key.shadow.camera.near = 1;
	key.shadow.camera.far = 20;
	key.shadow.bias = -0.0004;
	key.shadow.normalBias = 0.025;
	key.shadow.radius = 4;
	scene.add(key, key.target);

	const lampLight = new three.PointLight(0xffc98a, 7, 6.5, 1.8);

	lampLight.position.set(5.0, 1.55, 0.5);
	scene.add(lampLight);

	for (const z of [2.2, 3.8]) {
		const led = new three.PointLight(0xffb36b, 1.3, 3.2, 2);

		led.position.set(0.35, 0.3, z);
		scene.add(led);

		const cove = new three.PointLight(0xffb36b, 1.1, 3.2, 2);

		cove.position.set(0.35, 2.6, z);
		scene.add(cove);
	}

	const agentLight = new three.PointLight(0x5eead4, 0.7, 3, 2);

	scene.add(agentLight);

	// ---------------------------------------------------------------- procedural textures
	const makeTexture = (size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, repeat?: [number, number]) => {
		const surface = document.createElement('canvas');

		surface.width = size;
		surface.height = size;
		draw(surface.getContext('2d')!, size);

		const texture = own(new three.CanvasTexture(surface));

		texture.colorSpace = three.SRGBColorSpace;
		texture.anisotropy = anisotropy;

		if (repeat) {
			texture.wrapS = three.RepeatWrapping;
			texture.wrapT = three.RepeatWrapping;
			texture.repeat.set(repeat[0], repeat[1]);
		}

		return texture;
	};
	const material = (params: THREE.MeshStandardMaterialParameters) => own(new three.MeshStandardMaterial(params));
	const addBox = (parent: THREE.Object3D, size: [number, number, number], at: [number, number, number], mat: THREE.Material, shadows = true) => {
		const mesh = new three.Mesh(own(new three.BoxGeometry(...size)), mat);

		mesh.position.set(...at);
		mesh.castShadow = shadows;
		mesh.receiveShadow = true;
		parent.add(mesh);

		return mesh;
	};
	const glowTexture = makeTexture(128, (g, s) => {
		const gradient = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);

		gradient.addColorStop(0, 'rgba(255,255,255,1)');
		gradient.addColorStop(0.3, 'rgba(255,255,255,0.35)');
		gradient.addColorStop(1, 'rgba(255,255,255,0)');
		g.fillStyle = gradient;
		g.fillRect(0, 0, s, s);
	});
	const glow = (color: number, size: number, opacity: number) => {
		const sprite = new three.Sprite(
			own(new three.SpriteMaterial({ map: glowTexture, color, transparent: true, opacity, blending: three.AdditiveBlending, depthWrite: false })),
		);

		sprite.scale.set(size, size, 1);

		return sprite;
	};

	const floorTexture = makeTexture(
		1024,
		(g, s) => {
			const plank = s / 14;

			for (let i = 0; i < 14; i++) {
				const lightness = 36 + ((i * 37) % 11);

				g.fillStyle = `hsl(${24 + (i % 3)},42%,${lightness}%)`;
				g.fillRect(0, i * plank, s, plank);

				for (let k = 0; k < 26; k++) {
					g.strokeStyle = `rgba(40,20,8,${0.05 + ((k * 7 + i) % 5) * 0.015})`;
					g.lineWidth = 1;
					g.beginPath();
					const y = i * plank + ((k * 53 + i * 11) % 100) / 100 * plank;

					g.moveTo(0, y);
					g.bezierCurveTo(s * 0.3, y + 3, s * 0.6, y - 3, s, y + 1);
					g.stroke();
				}

				g.fillStyle = 'rgba(30,14,4,0.55)';
				g.fillRect(0, i * plank, s, 2);
				g.fillRect(((i * 331) % 700) + 120, i * plank, 2, plank);
			}
		},
		[2, 2],
	);
	const rugTexture = makeTexture(512, (g, s) => {
		g.fillStyle = '#cdbfa8';
		g.fillRect(0, 0, s, s);
		g.fillStyle = '#ddd0ba';
		g.fillRect(s * 0.05, s * 0.05, s * 0.9, s * 0.9);
		g.fillStyle = '#d3c5ac';
		g.fillRect(s * 0.14, s * 0.14, s * 0.72, s * 0.72);

		for (let i = 0; i < 2600; i++) {
			g.fillStyle = `rgba(${120 + (i % 60)},${105 + (i % 50)},${85 + (i % 40)},0.08)`;
			g.fillRect(((i * 97) % s), ((i * 57) % s), 2, 2);
		}
	});
	const artTexture = makeTexture(512, (g, s) => {
		g.fillStyle = '#dccdb4';
		g.fillRect(0, 0, s, s);
		g.fillStyle = '#b8a384';
		g.fillRect(s * 0.14, s * 0.16, s * 0.5, s * 0.68);
		g.fillStyle = '#8d7a5c';
		g.fillRect(s * 0.58, s * 0.3, s * 0.28, s * 0.34);
		g.fillStyle = 'rgba(205,187,157,0.7)';
		g.fillRect(s * 0.24, s * 0.4, s * 0.5, s * 0.4);
		g.strokeStyle = 'rgba(90,70,45,0.5)';
		g.lineWidth = 4;
		g.beginPath();
		g.moveTo(s * 0.18, s * 0.78);
		g.lineTo(s * 0.8, s * 0.22);
		g.stroke();
	});

	// ---------------------------------------------------------------- room shell
	const wood = material({ color: 0x8a5d3f, roughness: 0.62 });
	const plaster = material({ color: 0xb98f66, roughness: 0.9 });
	const trim = material({ color: 0xe0cfb8, roughness: 0.8 });
	const dark = material({ color: 0x2a1a10, roughness: 0.9 });

	addBox(scene, [ROOM + 0.15, 0.16, ROOM + 0.15], [(ROOM - 0.15) / 2, -0.08, (ROOM - 0.15) / 2], material({ color: 0x5a3d29, roughness: 0.8 }));

	const floor = new three.Mesh(own(new three.PlaneGeometry(ROOM, ROOM)), material({ map: floorTexture, roughness: 0.55 }));

	floor.rotation.x = -Math.PI / 2;
	floor.position.set(ROOM / 2, 0.001, ROOM / 2);
	floor.receiveShadow = true;
	scene.add(floor);

	// left wall (x = 0): slatted TV wall; right wall (z = 0): plaster with a big picture
	addBox(scene, [0.15, WALL_HEIGHT, ROOM + 0.15], [-0.075, WALL_HEIGHT / 2, (ROOM - 0.15) / 2], trim);
	addBox(scene, [ROOM + 0.15, WALL_HEIGHT, 0.15], [(ROOM - 0.15) / 2, WALL_HEIGHT / 2, -0.075], trim);
	addBox(scene, [0.02, WALL_HEIGHT - 0.14, ROOM], [0.011, 0.14 + (WALL_HEIGHT - 0.14) / 2, ROOM / 2], dark, false);
	addBox(scene, [ROOM, WALL_HEIGHT - 0.14, 0.02], [ROOM / 2, 0.14 + (WALL_HEIGHT - 0.14) / 2, 0.011], plaster, false);
	addBox(scene, [0.03, 0.14, ROOM], [0.015, 0.07, ROOM / 2], material({ color: 0x4d3022, roughness: 0.7 }), false);
	addBox(scene, [ROOM, 0.14, 0.03], [ROOM / 2, 0.07, 0.015], material({ color: 0x6a4430, roughness: 0.7 }), false);

	const slats = new three.InstancedMesh(own(new three.BoxGeometry(0.045, WALL_HEIGHT - 0.14, 0.05)), wood, 46);
	const slatPlace = new three.Object3D();

	for (let i = 0; i < 46; i++) {
		slatPlace.position.set(0.045, 0.14 + (WALL_HEIGHT - 0.14) / 2, 1.45 + i * 0.081);
		slatPlace.updateMatrix();
		slats.setMatrixAt(i, slatPlace.matrix);
	}

	slats.castShadow = true;
	slats.receiveShadow = true;
	scene.add(slats);

	// big picture over the sofa
	const pictureFrame = material({ color: 0x4a2f1d, roughness: 0.55 });

	addBox(scene, [1.62, 1.22, 0.05], [2.9, 1.75, 0.04], pictureFrame);
	addBox(scene, [1.5, 1.1, 0.02], [2.9, 1.75, 0.07], material({ map: artTexture, roughness: 0.85 }), false);

	// LED strips (emissive) with soft glow along the TV wall
	const ledMaterial = own(new three.MeshBasicMaterial({ color: 0xffd7a0 }));

	for (const [y, from, to] of [
		[0.27, 1.8, 4.2],
		[2.72, 1.4, 5.0],
	] as [number, number, number][]) {
		addBox(scene, [0.03, 0.025, to - from], [0.04, y, (from + to) / 2], ledMaterial, false);

		for (let k = 0; k < 7; k++) {
			const spot = glow(0xffb36b, 0.9, 0.4);

			spot.position.set(0.12, y, from + ((to - from) * k) / 6);
			scene.add(spot);
		}
	}

	// ---------------------------------------------------------------- pieces
	const pieces: Piece[] = [];
	/** Set once the canvas has a size; before that nothing may be rendered. */
	let live = false;
	const registerPiece = (group: THREE.Group, delay: number, restY: number, ripple: [number, number] | undefined, sway?: number): Piece => {
		const piece: Piece = { group, delay, restY, ripple, ready: false, readyAt: 0, landed: false, sway };

		group.visible = false;
		group.position.y = restY + 4;
		scene.add(group);
		pieces.push(piece);

		return piece;
	};
	const markReady = (piece: Piece, now: number) => {
		piece.ready = true;
		piece.readyAt = now;

		if (reduced && live) {
			render(100);
		}
	};
	const loader = new GLTFLoader();
	const loadModel = (id: string, delay: number, x: number, y: number, z: number, yaw: number, ripple: boolean, sway?: number) => {
		const group = new three.Group();
		const piece = registerPiece(group, delay, y, ripple ? [x, z] : undefined, sway);

		group.position.set(x, y + 4, z);
		group.rotation.y = yaw;
		loader.load(
			`${MODELS}/${id}/${id}.gltf`,
			(gltf) => {
				if (isDestroyed()) {
					return;
				}

				gltf.scene.traverse((node) => {
					const mesh = node as THREE.Mesh;

					if (mesh.isMesh) {
						mesh.castShadow = true;
						mesh.receiveShadow = true;
						disposables.push(mesh.geometry);

						for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
							disposables.push(mat);

							const maps = mat as THREE.MeshStandardMaterial;

							for (const map of [maps.map, maps.normalMap, maps.roughnessMap, maps.metalnessMap, maps.aoMap]) {
								if (map) {
									map.anisotropy = anisotropy;
									disposables.push(map);
								}
							}
						}
					}
				});
				group.add(gltf.scene);
				markReady(piece, performance.now() / 1000);
			},
			undefined,
			() => undefined,
		);
	};
	const procedural = (build: (group: THREE.Group) => void, delay: number, x: number, z: number, ripple: boolean, sway?: number) => {
		const group = new three.Group();

		group.position.set(x, 0, z);
		build(group);

		const piece = registerPiece(group, delay, 0, ripple ? [x, z] : undefined, sway);

		markReady(piece, 0);

		return piece;
	};

	// rug
	procedural(
		(group) => {
			const rug = new three.Mesh(own(new three.PlaneGeometry(3.6, 2.9)), material({ map: rugTexture, roughness: 1 }));

			rug.rotation.x = -Math.PI / 2;
			rug.position.y = 0.012;
			rug.receiveShadow = true;
			group.add(rug);
		},
		0.3,
		3.0,
		2.7,
		false,
	);

	// TV unit: hung console, TV and a few things on it
	procedural(
		(group) => {
			const unit = material({ color: 0x7a5236, roughness: 0.5 });

			addBox(group, [0.46, 0.4, 2.6], [0.23, 0.5, 0], unit).position.x = 0.23;
			addBox(group, [0.04, 1.02, 1.85], [0.09, 1.55, 0], material({ color: 0x07080b, roughness: 0.4 }));

			const screen = new three.Mesh(
				own(new three.PlaneGeometry(1.76, 0.96)),
				material({ color: 0x10141c, roughness: 0.12, metalness: 0.4 }),
			);

			screen.rotation.y = Math.PI / 2;
			screen.position.set(0.112, 1.55, 0);
			group.add(screen);

			const vase = new three.Mesh(own(new three.CylinderGeometry(0.05, 0.07, 0.24, 18)), material({ color: 0xe7d9c0, roughness: 0.5 }));

			vase.position.set(0.22, 0.82, -0.8);
			vase.castShadow = true;
			group.add(vase);
			addBox(group, [0.3, 0.05, 0.22], [0.2, 0.725, 0.7], material({ color: 0xd28a5a, roughness: 0.7 }));
			addBox(group, [0.26, 0.05, 0.18], [0.2, 0.775, 0.7], material({ color: 0xe7d7bd, roughness: 0.7 }));
		},
		0.6,
		0,
		3.0,
		false,
	);

	// ------------------------------------------------------------ modern furniture (rounded shapes, soft fabric)
	const noise = makeTexture(
		256,
		(g, s) => {
			for (let i = 0; i < 9000; i++) {
				const v = 90 + ((i * 7919) % 120);

				g.fillStyle = `rgb(${v},${v},${v})`;
				g.fillRect((i * 97) % s, (i * 57 + (i >> 3)) % s, 2, 2);
			}
		},
		[3, 3],
	);

	noise.colorSpace = three.NoColorSpace;
	noise.needsUpdate = true;

	const fabric = (color: number) =>
		own(
			new three.MeshPhysicalMaterial({
				color,
				roughness: 0.95,
				sheen: 1,
				sheenRoughness: 0.85,
				sheenColor: new three.Color(0xfff2e0),
				bumpMap: noise,
				bumpScale: 1.2,
			}),
		);
	const rbox = (
		parent: THREE.Object3D,
		size: [number, number, number],
		radius: number,
		at: [number, number, number],
		mat: THREE.Material,
		tilt = 0,
		roll = 0,
	) => {
		const mesh = new three.Mesh(own(new RoundedBoxGeometry(size[0], size[1], size[2], 5, radius)), mat);

		mesh.position.set(...at);
		mesh.rotation.x = tilt;
		mesh.rotation.z = roll;
		mesh.castShadow = true;
		mesh.receiveShadow = true;
		parent.add(mesh);

		return mesh;
	};
	const addCylinder = (
		parent: THREE.Object3D,
		radius: [number, number],
		h: number,
		at: [number, number, number],
		mat: THREE.Material,
		segments = 32,
	) => {
		const mesh = new three.Mesh(own(new three.CylinderGeometry(radius[0], radius[1], h, segments)), mat);

		mesh.position.set(...at);
		mesh.castShadow = true;
		mesh.receiveShadow = true;
		parent.add(mesh);

		return mesh;
	};
	const legWood = material({ color: 0x3a2a1e, roughness: 0.45 });
	const warmWood = material({ color: 0xb98a5c, roughness: 0.55 });

	// tall niche beside the TV with lit shelves and small objects
	procedural(
		(group) => {
			// narrower than the side boards, so no two faces share a plane (that made the edge flicker)
			addBox(group, [0.03, 2.55, 1.04], [0.03, 1.4, 0], dark, false);
			addBox(group, [0.3, 2.6, 0.04], [0.15, 1.4, -0.53], warmWood);
			addBox(group, [0.3, 2.6, 0.04], [0.15, 1.4, 0.53], warmWood);

			const stuff = [0xe7d7bd, 0x7a8f6a, 0xd28a5a, 0xc9c3b8, 0x8a6a4a, 0xf2eee6];

			[0.25, 0.85, 1.45, 2.05, 2.65].forEach((y, row) => {
				addBox(group, [0.29, 0.035, 1.06], [0.145, y, 0], warmWood);
				addBox(group, [0.02, 0.014, 1.0], [0.06, y - 0.03, 0], ledMaterial, false);

				const spot = glow(0xffb36b, 0.8, 0.32);

				spot.position.set(0.12, y - 0.05, 0);
				group.add(spot);

				if (row === 4) {
					return;
				}

				for (let i = 0; i < 5; i++) {
					const z = -0.42 + i * 0.2 + (row % 2) * 0.03;
					const color = stuff[(row * 5 + i) % stuff.length]!;
					const shelfTop = y + 0.0175;

					switch ((row * 5 + i) % 4) {
						case 0: {
							const h = 0.24 + (i % 3) * 0.04;

							addBox(group, [0.16, h, 0.045], [0.14, shelfTop + h / 2, z], material({ color, roughness: 0.7 }));
							break;
						}
						case 1: {
							addCylinder(group, [0.04, 0.05], 0.2, [0.14, shelfTop + 0.1, z], material({ color, roughness: 0.5 }), 20);
							break;
						}
						case 2: {
							addBox(group, [0.18, 0.05, 0.14], [0.14, shelfTop + 0.025, z], material({ color, roughness: 0.7 }));
							addBox(group, [0.15, 0.05, 0.12], [0.14, shelfTop + 0.075, z], material({ color: stuff[(i + 2) % stuff.length]!, roughness: 0.7 }));
							break;
						}
						default: {
							const ball = new three.Mesh(own(new three.SphereGeometry(0.065, 20, 14)), material({ color, roughness: 0.4 }));

							ball.position.set(0.14, shelfTop + 0.065, z);
							ball.castShadow = true;
							group.add(ball);
						}
					}
				}
			});
		},
		0.9,
		0,
		0.8,
		true,
	);

	// corner sofa along the right wall: base, loose cushions, a chaise, pillows and a throw
	const sofaFabric = fabric(0xd9cfc0);
	const sofaBack = fabric(0xcfc4b3);

	procedural(
		(group) => {
			for (const [lx, lz] of [[-1.55, 0.1], [1.55, 0.1], [-1.55, 2.3], [-0.55, 2.3], [1.55, 0.9]] as [number, number][]) {
				addCylinder(group, [0.025, 0.02], 0.08, [lx, 0.04, lz], legWood, 10);
			}

			rbox(group, [3.0, 0.3, 0.98], 0.05, [0, 0.23, 0.49], sofaFabric);
			rbox(group, [3.0, 0.52, 0.2], 0.07, [0, 0.62, 0.12], sofaBack);

			for (const x of [-0.98, 0, 0.98]) {
				rbox(group, [0.96, 0.14, 0.78], 0.06, [x, 0.45, 0.56], sofaFabric);
				rbox(group, [0.94, 0.4, 0.2], 0.09, [x, 0.68, 0.3], sofaBack, -0.17);
			}

			// chaise at the left end, sticking out towards the room
			rbox(group, [0.92, 0.3, 1.55], 0.05, [-1.05, 0.23, 1.75], sofaFabric);
			rbox(group, [0.9, 0.14, 1.5], 0.06, [-1.05, 0.45, 1.75], sofaFabric);
			rbox(group, [0.24, 0.6, 2.5], 0.08, [-1.63, 0.38, 1.25], sofaFabric);
			rbox(group, [0.24, 0.6, 0.98], 0.08, [1.62, 0.38, 0.49], sofaFabric);

			// pillows and an olive throw on the chaise (it rests above the cushion and hangs over its front edge)
			rbox(group, [0.42, 0.42, 0.13], 0.06, [0.95, 0.68, 0.5], fabric(0xc98a5f), -0.5, 0.2);
			rbox(group, [0.42, 0.42, 0.13], 0.06, [-0.7, 0.68, 0.5], fabric(0x8b9a72), -0.5, -0.2);
			rbox(group, [0.4, 0.4, 0.12], 0.06, [-0.2, 0.67, 0.5], fabric(0xe8ddca), -0.5, 0.05);
			rbox(group, [0.8, 0.045, 1.0], 0.02, [-1.02, 0.555, 2.02], fabric(0x56603f));
			rbox(group, [0.8, 0.36, 0.04], 0.015, [-1.02, 0.385, 2.545], fabric(0x56603f));
		},
		1.2,
		3.05,
		0,
		true,
	).ripple = [3.05, 1.0];

	// round walnut coffee table with books, a vase and a cup
	procedural(
		(group) => {
			const walnut = material({ color: 0x4d3524, roughness: 0.42 });

			addCylinder(group, [0.6, 0.6], 0.06, [0, 0.4, 0], walnut, 56);
			addCylinder(group, [0.28, 0.36], 0.37, [0, 0.185, 0], material({ color: 0x3f2a1c, roughness: 0.5 }), 40);
			rbox(group, [0.34, 0.045, 0.25], 0.012, [-0.28, 0.452, 0.1], material({ color: 0xe7d7bd, roughness: 0.7 }), 0, 0.04);
			rbox(group, [0.29, 0.04, 0.21], 0.012, [-0.28, 0.495, 0.1], material({ color: 0x7a8f6a, roughness: 0.7 }), 0, -0.05);

			const vase = material({ color: 0xe6d9c4, roughness: 0.35 });

			addCylinder(group, [0.045, 0.06], 0.22, [0.3, 0.54, -0.12], vase, 24);

			for (let k = 0; k < 4; k++) {
				const stem = addCylinder(group, [0.004, 0.004], 0.34, [0.3 + (k - 1.5) * 0.02, 0.8, -0.12], material({ color: 0x5a4630, roughness: 0.9 }), 6);

				stem.rotation.z = (k - 1.5) * 0.22;
				stem.rotation.x = (k % 2) * 0.2 - 0.1;

				const leaf = new three.Mesh(own(new three.SphereGeometry(0.035, 10, 8)), material({ color: 0x7e8c68, roughness: 0.7 }));

				leaf.scale.set(1, 0.35, 0.6);
				leaf.position.set(0.3 + (k - 1.5) * 0.085, 0.93 - Math.abs(k - 1.5) * 0.04, -0.12);
				leaf.castShadow = true;
				group.add(leaf);
			}

			addCylinder(group, [0.04, 0.032], 0.07, [0.1, 0.465, 0.3], material({ color: 0xf4f0e8, roughness: 0.25 }), 20);
		},
		1.5,
		3.0,
		3.35,
		true,
	);

	loadModel('potted_plant_04', 1.8, 3.12, 0.43, 3.28, 0.6, false, 0.4);

	// bouclé lounge armchair turned towards the table
	const armchair = procedural(
		(group) => {
			const boucle = fabric(0xb9a891);

			for (const [lx, lz] of [[-0.34, -0.3], [0.34, -0.3], [-0.34, 0.3], [0.34, 0.3]] as [number, number][]) {
				const leg = addCylinder(group, [0.022, 0.016], 0.2, [lx, 0.1, lz], legWood, 10);

				leg.rotation.x = lz * 0.3;
				leg.rotation.z = -lx * 0.3;
			}

			rbox(group, [0.82, 0.22, 0.82], 0.06, [0, 0.31, 0], boucle);
			rbox(group, [0.7, 0.14, 0.62], 0.06, [0, 0.49, 0.07], boucle);
			rbox(group, [0.84, 0.55, 0.18], 0.08, [0, 0.62, -0.33], boucle, -0.22);
			rbox(group, [0.14, 0.34, 0.74], 0.06, [-0.4, 0.5, 0], boucle);
			rbox(group, [0.14, 0.34, 0.74], 0.06, [0.4, 0.5, 0], boucle);
		},
		2.1,
		4.4,
		2.8,
		true,
	);

	armchair.group.rotation.y = -1.2;

	// pouf by the table
	procedural(
		(group) => {
			const boucle = fabric(0xcfc5b5);

			addCylinder(group, [0.3, 0.3], 0.34, [0, 0.19, 0], boucle, 40);

			for (const y of [0.02, 0.36]) {
				const ring = new three.Mesh(own(new three.TorusGeometry(0.3, 0.035, 14, 40)), boucle);

				ring.rotation.x = Math.PI / 2;
				ring.position.y = y;
				ring.castShadow = true;
				group.add(ring);
			}

			addCylinder(group, [0.3, 0.3], 0.03, [0, 0.375, 0], boucle, 40);
		},
		2.4,
		3.75,
		4.3,
		true,
	);



	// olive tree in the front corner of the TV wall (procedural: trunk, branches, ~400 leaves)
	procedural(
		(group) => {
			const potMaterial = material({ color: 0xd2c4ac, roughness: 0.85, side: three.DoubleSide });
			const pot = new three.Mesh(own(new three.CylinderGeometry(0.26, 0.2, 0.46, 32, 1, true)), potMaterial);

			pot.position.y = 0.23;
			pot.castShadow = true;
			pot.receiveShadow = true;
			group.add(pot);

			const rim = new three.Mesh(own(new three.TorusGeometry(0.26, 0.016, 10, 40)), potMaterial);

			rim.rotation.x = Math.PI / 2;
			rim.position.y = 0.46;
			group.add(rim);

			const bottom = new three.Mesh(own(new three.CircleGeometry(0.2, 28)), potMaterial);

			bottom.rotation.x = Math.PI / 2;
			bottom.position.y = 0.003;
			group.add(bottom);

			const soil = new three.Mesh(own(new three.CircleGeometry(0.245, 32)), material({ color: 0x2b2118, roughness: 1 }));

			soil.rotation.x = -Math.PI / 2;
			soil.position.y = 0.4;
			soil.receiveShadow = true;
			group.add(soil);

			const bark = material({ color: 0x5a4630, roughness: 0.9 });
			const trunk = new three.Mesh(own(new three.CylinderGeometry(0.03, 0.055, 1.35, 10)), bark);

			trunk.position.y = 1.1;
			trunk.castShadow = true;
			group.add(trunk);

			const crownCentre = new three.Vector3(0, 1.95, 0);

			for (let i = 0; i < 5; i++) {
				const angle = i * 1.26;
				const branch = new three.Mesh(own(new three.CylinderGeometry(0.008, 0.02, 0.6, 6)), bark);

				branch.position.set(Math.cos(angle) * 0.14, 1.78, Math.sin(angle) * 0.14);
				branch.rotation.set(Math.sin(angle) * 0.7, 0, -Math.cos(angle) * 0.7);
				group.add(branch);
			}

			const count = 420;
			const leaves = new three.InstancedMesh(
				own(new three.SphereGeometry(0.065, 8, 6)),
				material({ color: 0xffffff, roughness: 0.65, side: three.DoubleSide }),
				count,
			);
			const place = new three.Object3D();
			const tint = new three.Color();
			const greens = [0x6f7f5a, 0x7e8c68, 0x5d6b4b, 0x8f9b78, 0x4f5d40, 0x9aa585];

			for (let i = 0; i < count; i++) {
				const k = (i + 0.5) / count;
				const polar = Math.acos(1 - 2 * k);
				const azimuth = i * 2.399963;
				const radius = 0.5 * Math.cbrt(0.35 + 0.65 * ((i * 7919) % 100) / 100);

				place.position.set(
					crownCentre.x + Math.sin(polar) * Math.cos(azimuth) * radius * 1.05,
					crownCentre.y + Math.cos(polar) * radius * 0.85,
					crownCentre.z + Math.sin(polar) * Math.sin(azimuth) * radius * 1.05,
				);
				place.rotation.set(i * 0.7, i * 1.3, i * 0.37);
				place.scale.set(1.6, 0.24, 0.5);
				place.updateMatrix();
				leaves.setMatrixAt(i, place.matrix);
				leaves.setColorAt(i, tint.setHex(greens[i % greens.length]!));
			}

			leaves.castShadow = true;
			leaves.receiveShadow = true;
			group.add(leaves);
		},
		3.0,
		0.75,
		4.55,
		true,
		2.2,
	);

	// floor lamp with a dome shade next to the sofa
	procedural(
		(group) => {
			const metal = material({ color: 0x1b1b1b, roughness: 0.4, metalness: 0.6 });
			const base = new three.Mesh(own(new three.CylinderGeometry(0.2, 0.22, 0.03, 28)), metal);

			base.position.y = 0.015;
			base.castShadow = true;
			group.add(base);

			const pole = new three.Mesh(own(new three.CylinderGeometry(0.011, 0.011, 1.6, 10)), metal);

			pole.position.y = 0.83;
			pole.castShadow = true;
			group.add(pole);

			const dome = new three.Mesh(
				own(new three.SphereGeometry(0.3, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2)),
				material({ color: 0x1d1d1d, roughness: 0.5, metalness: 0.3, side: three.DoubleSide }),
			);

			dome.position.y = 1.65;
			dome.castShadow = true;
			group.add(dome);

			const bulb = new three.Mesh(own(new three.CircleGeometry(0.27, 28)), own(new three.MeshBasicMaterial({ color: 0xffd9a0 })));

			bulb.rotation.x = Math.PI / 2;
			bulb.position.y = 1.64;
			group.add(bulb);

			const halo = glow(0xffc98a, 1.5, 0.45);

			halo.position.y = 1.55;
			group.add(halo);
		},
		3.3,
		5.0,
		0.5,
		true,
	);

	// ---------------------------------------------------------------- the agent and the dust
	const agentTrail: THREE.Sprite[] = [];
	const agentHead = glow(0x5eead4, 0.5, 0.95);
	const agentCore = new three.Mesh(own(new three.SphereGeometry(0.035, 12, 10)), own(new three.MeshBasicMaterial({ color: 0xffffff })));

	scene.add(agentHead, agentCore);

	for (let i = 0; i < 16; i++) {
		const spark = glow(0x5eead4, 0.18, 0);

		agentTrail.push(spark);
		scene.add(spark);
	}

	const dustCount = 70;
	const dustPositions = new Float32Array(dustCount * 3);
	const dustGeometry = own(new three.BufferGeometry());

	dustGeometry.setAttribute('position', new three.BufferAttribute(dustPositions, 3));

	const dust = new three.Points(
		dustGeometry,
		own(new three.PointsMaterial({ color: 0xffe2b0, size: 0.03, transparent: true, opacity: 0.55, blending: three.AdditiveBlending, depthWrite: false })),
	);

	scene.add(dust);

	const ripples: { mesh: THREE.Mesh; start: number }[] = [];
	const rippleGeometry = own(new three.RingGeometry(0.06, 0.085, 48));

	// ---------------------------------------------------------------- sizing and the frame
	let dist = 12;
	const elevation = (33 * Math.PI) / 180;
	let width = 0;
	let height = 0;

	const fit = () => {
		width = canvas.clientWidth;
		height = canvas.clientHeight;

		if (!width || !height) {
			return false;
		}

		renderer.setSize(width, height, false);
		camera.aspect = width / height;

		const vertical = Math.tan((camera.fov * Math.PI) / 360);
		const horizontal = vertical * camera.aspect;

		dist = Math.max(4.3 / horizontal, 3.7 / vertical);
		// a small positive offset lifts the picture; kept low so the room sits under the logo
		camera.setViewOffset(width, height, 0, height * 0.02, width, height);
		camera.updateProjectionMatrix();

		return true;
	};
	const clock = { last: 0 };
	let frameId = 0;
	const started = performance.now() / 1000;

	function render(t: number) {
		if (!width || !height) {
			return;
		}

		const dt = Math.min(0.1, Math.max(0, t - clock.last));

		clock.last = t;

		const yaw = Math.PI / 4 + (reduced ? 0 : 0.3 * Math.sin(t * 0.25));

		camera.position.set(
			target.x + dist * Math.cos(elevation) * Math.sin(yaw),
			target.y + dist * Math.sin(elevation),
			target.z + dist * Math.cos(elevation) * Math.cos(yaw),
		);
		camera.lookAt(target);

		const now = reduced ? 1000 : t;

		for (const piece of pieces) {
			if (!piece.ready) {
				continue;
			}

			const startAt = Math.max(piece.delay, piece.readyAt - started);
			const u = Math.min(1, Math.max(0, (now - startAt) / DROP_SECONDS));

			if (u <= 0) {
				continue;
			}

			piece.group.visible = true;
			piece.group.position.y = piece.restY + (1 - (1 - Math.pow(1 - u, 3))) * 3.6;

			if (piece.sway && !reduced) {
				piece.group.rotation.z = Math.sin(t * 1.3 + piece.sway) * 0.012 * u;
			}

			if (u >= 1 && !piece.landed) {
				piece.landed = true;

				if (piece.ripple && !reduced) {
					const mesh = new three.Mesh(
						rippleGeometry,
						new three.MeshBasicMaterial({ color: 0x5eead4, transparent: true, opacity: 0.8, blending: three.AdditiveBlending, depthWrite: false }),
					);

					mesh.rotation.x = -Math.PI / 2;
					mesh.position.set(piece.ripple[0], 0.02, piece.ripple[1]);
					scene.add(mesh);
					ripples.push({ mesh, start: t });
				}
			}
		}

		for (let i = ripples.length - 1; i >= 0; i--) {
			const ripple = ripples[i]!;
			const age = (t - ripple.start) / RIPPLE_SECONDS;

			if (age >= 1) {
				scene.remove(ripple.mesh);
				(ripple.mesh.material as THREE.Material).dispose();
				ripples.splice(i, 1);
				continue;
			}

			ripple.mesh.scale.setScalar(1 + age * 9);
			(ripple.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - age) * 0.8;
		}

		// the agent circles above the room and leaves a fading trail
		const ax = 2.6 + 2.3 * Math.cos(t * 0.55);
		const ay = 2.7 + 0.25 * Math.sin(t * 1.3);
		const az = 2.6 + 2.1 * Math.sin(t * 0.7);

		agentHead.position.set(ax, ay, az);
		agentCore.position.set(ax, ay, az);
		agentLight.position.set(ax, ay - 0.1, az);

		for (let i = 0; i < agentTrail.length; i++) {
			const back = (agentTrail.length - i) * 0.07;
			const spark = agentTrail[i]!;

			spark.position.set(2.6 + 2.3 * Math.cos((t - back) * 0.55), 2.7 + 0.25 * Math.sin((t - back) * 1.3), 2.6 + 2.1 * Math.sin((t - back) * 0.7));
			(spark.material as THREE.SpriteMaterial).opacity = (i / agentTrail.length) * 0.55;
			spark.scale.setScalar(0.1 + (i / agentTrail.length) * 0.16);
		}

		// lamp flicker and drifting dust
		lampLight.intensity = 7 + (reduced ? 0 : Math.sin(t * 2.3) * 0.25);

		for (let i = 0; i < dustCount; i++) {
			dustPositions[i * 3] = 2.6 + 2.5 * Math.sin(t * 0.09 * (1 + (i % 3) * 0.3) + i * 1.7);
			dustPositions[i * 3 + 1] = 0.3 + 2.2 * (0.5 + 0.5 * Math.sin(t * 0.17 + i));
			dustPositions[i * 3 + 2] = 2.6 + 2.5 * Math.cos(t * 0.08 * (1 + (i % 4) * 0.2) + i * 2.3);
		}

		dustGeometry.attributes['position']!.needsUpdate = true;
		void dt;
		renderer.render(scene, camera);
	}

	const observer = new ResizeObserver(() => {
		if (fit() && reduced) {
			render(100);
		}
	});

	observer.observe(canvas);
	fit();
	live = true;

	if (reduced) {
		render(100);
	}

	const frame = () => {
		frameId = requestAnimationFrame(frame);
		render(performance.now() / 1000 - started);
	};

	if (!reduced) {
		frameId = requestAnimationFrame(frame);
	}

	return () => {
		cancelAnimationFrame(frameId);
		observer.disconnect();

		for (const item of disposables) {
			item.dispose();
		}

		for (const ripple of ripples) {
			(ripple.mesh.material as THREE.Material).dispose();
		}

		renderer.dispose();
		renderer.forceContextLoss();
	};
}
