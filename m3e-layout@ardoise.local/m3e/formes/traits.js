// Features of a rounded polygon: the pieces the morph matches between two shapes. A feature is a run of contiguous
// cubics, either an edge (a straight side, ignorable when matching) or a corner (convex or concave). Built by the
// polygon, already continuous.
//
// Port of androidx.graphics:graphics-shapes 1.1.0 (Features.kt), Apache License 2.0,
// Copyright 2022 The Android Open Source Project.

export class Edge {
    constructor(cubics) {
        this.cubics = cubics;
    }

    get isEdge() { return true; }
    get isCorner() { return false; }
    get isConvexCorner() { return false; }
    get isConcaveCorner() { return false; }

    transformed(f) {
        return new Edge(this.cubics.map(c => c.transformed(f)));
    }
}

export class Corner {
    constructor(cubics, convex = true) {
        this.cubics = cubics;
        this.convex = convex;
    }

    get isEdge() { return false; }
    get isCorner() { return true; }
    get isConvexCorner() { return this.convex; }
    get isConcaveCorner() { return !this.convex; }

    transformed(f) {
        return new Corner(this.cubics.map(c => c.transformed(f)), this.convex);
    }
}
