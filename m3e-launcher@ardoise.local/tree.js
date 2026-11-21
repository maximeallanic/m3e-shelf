// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// First descendant (depth first) of `root` satisfying `match`, through the public get_children() only. No Shell import:
// unit-testable with plain objects.
export function findDescendant(root, match) {
    for (const child of root.get_children()) {
        if (match(child))
            return child;
        const found = findDescendant(child, match);
        if (found)
            return found;
    }
    return null;
}
