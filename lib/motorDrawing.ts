import * as T from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import type { Style } from "./motorPose";

export type DrawingPart = "shell" | "tooth" | "steel" | "coil" | "pole";
const DRAWING_LAYER = 1;
const looks: Record<Style, readonly [number, number, number, number]> = {
  drawing: [0.009, 0.19, 0.34, 0],
  soft: [0.034, 0.37, 0.24, 0],
  trace: [0.004, 0.15, 0.34, 0.85],
  hologram: [0.046, 0.72, 0.57, 0.15],
  solid: [0, 0, 0, 0],
};

export function createMotorDrawing(
  root: T.Group,
  parts: Map<T.Material, DrawingPart>,
  housing: T.Mesh<T.LatheGeometry>,
) {
  const look = { value: new T.Vector4() };
  const ink = { value: new T.Color() };
  const scan = { value: 0 };
  const endView = { value: 0 };
  const endEdges = new Map<T.BufferGeometry, T.EdgesGeometry>();
  const endStroke = new T.LineBasicMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const endSign = { value: 1 };
  endStroke.onBeforeCompile = (shader) => {
    shader.uniforms.endSign = endSign;
    shader.vertexShader =
      "uniform float endSign;\n" +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        "#include <project_vertex>\nif(position.y*endSign<0.) gl_Position=vec4(2.,2.,2.,1.);",
      );
  };
  const surfaces = new Map<DrawingPart, T.ShaderMaterial>();
  const strokes = new Map<DrawingPart, T.LineBasicMaterial>();
  const edges = new Map<T.BufferGeometry, T.EdgesGeometry>();
  const overlays: T.Object3D[] = [];
  const depth = new T.MeshBasicMaterial({
    colorWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  // The near magnets must still let us see through the side of the bell. Only
  // their axial end faces occlude the drawing of the opposite end of the ring.
  const poleDepth = depth.clone();
  poleDepth.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying float capNormal;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\ncapNormal=abs(normal.y);",
      );
    shader.fragmentShader =
      "varying float capNormal;\n" +
      shader.fragmentShader.replace(
        "#include <clipping_planes_fragment>",
        "#include <clipping_planes_fragment>\nif(capNormal<0.9) discard;",
      );
  };
  function attach(part: T.Mesh, overlay: T.Object3D) {
    overlay.layers.set(DRAWING_LAYER);
    part.add(overlay);
    overlays.push(overlay);
  }

  // Keep one housing silhouette around the windings in the axial drawing.
  // Both rims come from the bell profile. Only the camera-facing one is drawn.
  const { points, segments } = housing.geometry.parameters;
  const radius = Math.max(...points.map((p) => p.x));
  const rimPoints: T.Vector3[] = [];
  for (const point of points.filter((p) => p.x === radius)) {
    for (let i = 0; i < segments; i++) {
      for (const j of [i, i + 1]) {
        const angle = (j * 2 * Math.PI) / segments;
        rimPoints.push(new T.Vector3(radius * Math.sin(angle), point.y, radius * Math.cos(angle)));
      }
    }
  }
  const housingOutline = new T.BufferGeometry().setFromPoints(rimPoints);
  attach(housing, new T.LineSegments(housingOutline, endStroke));

  const meshes: T.Mesh[] = [];
  root.traverse((object) => {
    if (object instanceof T.Mesh) meshes.push(object);
  });
  for (const mesh of meshes) {
    const part = parts.get(mesh.material as T.Material);
    if (!part) continue;
    let surface = surfaces.get(part);
    if (!surface) {
      surface = new T.ShaderMaterial({
        uniforms: {
          look,
          ink,
          scan,
          endView,
          simplify: { value: Number(part === "shell" || part === "tooth" || part === "pole") },
          weight: { value: part === "pole" ? 0.5 : 0.85 },
          winding: { value: Number(["coil", "tooth", "pole"].includes(part)) },
        },
        transparent: true,
        depthWrite: false,
        vertexShader: `
          varying vec3 viewNormal, towardEye;
          varying float axialPosition;
          void main(){
            vec4 p=modelViewMatrix*vec4(position,1.);
            viewNormal=normalMatrix*normal;
            towardEye=-p.xyz;
            axialPosition=position.y;
            gl_Position=projectionMatrix*p;
          }`,
        fragmentShader: `
          varying vec3 viewNormal, towardEye;
          varying float axialPosition;
          uniform vec4 look; uniform vec3 ink; uniform float scan,weight,winding,endView,simplify;
          void main(){
            vec3 eye=isOrthographic ? vec3(0.,0.,1.) : normalize(towardEye);
            float rim=pow(1.-abs(dot(eye,normalize(viewNormal))),2.6);
            float axial=mix(1.,smoothstep(-1.4,0.95,axialPosition),look.w);
            float ends=mix(1.,0.22+0.78*smoothstep(0.5,0.88,abs(axialPosition)),winding);
            float bands=1.+scan*0.2*cos(90.*axialPosition);
            gl_FragColor=vec4(ink,(look.x+look.y*rim)*weight*axial*ends*bands*(1.-endView*simplify));
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      });
      surfaces.set(part, surface);
    }
    attach(mesh, new T.Mesh(mesh.geometry, surface));
    if (part !== "shell") {
      const mask = new T.Mesh(mesh.geometry, part === "pole" ? poleDepth : depth);
      mask.renderOrder = -1;
      attach(mesh, mask);
    }
    if (part === "coil") continue;
    let geometry = edges.get(mesh.geometry);
    if (!geometry) {
      geometry = new T.EdgesGeometry(mesh.geometry, 35);
      edges.set(mesh.geometry, geometry);
    }
    let stroke = strokes.get(part);
    if (!stroke) {
      stroke = new T.LineBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false });
      strokes.set(part, stroke);
    }
    const lines = new T.LineSegments(geometry, stroke);
    lines.renderOrder = 2;
    attach(mesh, lines);
    if (part === "pole" || part === "tooth") {
      // In end view the bevel and the extrusion project almost onto the same
      // boundary. Use only the perimeter of the two original flat caps; the
      // end-on pass selects the camera-facing one.
      let contour = endEdges.get(mesh.geometry);
      if (!contour) {
        const cap = mesh.geometry.groups.find((group) => group.materialIndex === 0)!;
        const caps = new T.BufferGeometry();
        caps.setAttribute("position", mesh.geometry.getAttribute("position"));
        caps.setIndex(Array.from({ length: cap.count }, (_, i) => cap.start + i));
        contour = new T.EdgesGeometry(caps);
        endEdges.set(mesh.geometry, contour);
      }
      const outline = new T.LineSegments(contour, endStroke);
      outline.renderOrder = 2;
      attach(mesh, outline);
    }
  }

  // During a dissolve, retain a resolved, premultiplied drawing frame. Both
  // appearances use the same camera and rotor transform in this animation tick.
  let drawingFrame: T.FramebufferTexture | undefined;
  const blend = new T.ShaderMaterial({
    uniforms: { drawingFrame: { value: null } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: T.CustomBlending,
    blendSrc: T.ConstantAlphaFactor,
    blendDst: T.OneMinusConstantAlphaFactor,
    toneMapped: false,
    vertexShader:
      "varying vec2 screenUV; void main(){screenUV=uv; gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader:
      "varying vec2 screenUV; uniform sampler2D drawingFrame; void main(){gl_FragColor=texture2D(drawingFrame,screenUV);}",
  });
  const quad = new FullScreenQuad(blend);
  return {
    render(
      renderer: T.WebGLRenderer,
      scene: T.Scene,
      camera: T.Camera,
      style: Style,
      physical: number,
      axiality: number,
    ) {
      if (physical < 1) {
        endView.value = T.MathUtils.smoothstep(Math.abs(axiality), 0.7, 0.97);
        endSign.value = Math.sign(axiality);
        look.value.fromArray(looks[style]);
        ink.value.set(style === "hologram" ? 0x45c8f5 : 0x749ab0);
        scan.value = Number(style === "hologram");
        for (const [part, stroke] of strokes) {
          stroke.color.set(style === "hologram" ? 0x97e8fa : 0x8daec0);
          stroke.opacity =
            look.value.z *
            (part === "pole" ? 0.6 : 0.85) *
            (part === "steel" ? 1 : 1 - endView.value);
        }
        endStroke.opacity = look.value.z * endView.value;
        endStroke.color.set(style === "hologram" ? 0x97e8fa : 0x8daec0);
        const layers = camera.layers.mask;
        camera.layers.set(DRAWING_LAYER);
        renderer.shadowMap.enabled = false;
        renderer.render(scene, camera);
        camera.layers.mask = layers;
        if (physical === 0) return;
        const { width, height } = renderer.domElement;
        if (drawingFrame?.image.width !== width || drawingFrame.image.height !== height) {
          drawingFrame?.dispose();
          drawingFrame = new T.FramebufferTexture(width, height);
          blend.uniforms.drawingFrame!.value = drawingFrame;
        }
        renderer.copyFramebufferToTexture(drawingFrame);
      }
      renderer.shadowMap.enabled = true;
      renderer.render(scene, camera);
      if (physical < 1) {
        blend.blendAlpha = 1 - physical;
        renderer.autoClear = false;
        quad.render(renderer);
        renderer.autoClear = true;
      }
    },
    dispose() {
      for (const o of overlays) o.removeFromParent();
      for (const geom of [...edges.values(), ...endEdges.values()]) geom.dispose();
      for (const mat of [
        ...surfaces.values(),
        ...strokes.values(),
        endStroke,
        depth,
        poleDepth,
        blend,
      ])
        mat.dispose();
      housingOutline.dispose();
      drawingFrame?.dispose();
      quad.dispose();
    },
  };
}
