// Validity of an animation target. No GI: tests/test_cible.js.
//
// A numeric target that is not finite (NaN, undefined turned into NaN by a read on a disposed actor, a division by a
// zero size) must never reach an actor property: GObject refuses `-nan` for a float property and logs it, and the track
// would spring around a value that does not exist. Colours and strings are not numbers and pass.
export const cibleValide = cible => typeof cible !== 'number' || Number.isFinite(cible);
