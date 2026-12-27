type Point = [number, number];
export function propose(input: {
  size: Point;
  polygons: Point[][];
  face: Point;
  faces: Point[];
  anchors?: Point[];
  sample?: number[];
}): [number, number, number, number];
