// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// Optical vertical centring of the text of a St.Label that sits in a circle or a pill (the notification counter of the status pill).
//
// A label centres its LINE BOX in the room it is given: ascent above the baseline, descent below it, rounded to whole pixels by
// the font backend. The ink of a digit (or a plus) is not the line box: digits stand on the baseline and have no descender, so
// with Roboto at 11 px the digit sits about a pixel above the middle of a 16 px disc. The cause is the difference between the
// line box and the ink, which depends on the font, its size, the script and the glyphs shown, so it is measured on the layout
// that is drawn (Pango's ink rectangle of the actual text) and not tuned for one scale or one language: the text actor is moved
// by the distance between the middle of its ink and the middle of the label, in whole pixels of the text's own texture (a text moved by
// a fraction of one is resampled and blurs).
import Pango from 'gi://Pango';

// The distance, in logical px, to move the text of `label` down so that the middle of its ink is the middle of the label's box
// (negative: up). 0 while the label has no text or no allocation yet.
export function inkOffset(label) {
    const text = label.clutter_text;
    if (!label.mapped || !text.text)
        return 0;
    const [ink] = text.get_layout().get_extents();
    if (ink.width <= 0 || ink.height <= 0)
        return 0;
    // The layout is laid out at the resolution the text is drawn at (the texture's pixels, resource scale), the allocation is in logical pixels.
    const inkMiddle = text.get_allocation_box().y1 + (ink.y + ink.height / 2) / Pango.SCALE / text.get_resource_scale();
    return label.get_allocation_box().get_height() / 2 - inkMiddle;
}

// Keep the ink of `label` centred as its text, its size and its place change. The offset applies to the text actor only: the
// label (the disc, its animations) is untouched.
export function centreInk(label) {
    const text = label.clutter_text;
    const apply = () => {
        // The text is drawn into a texture at the resolution Clutter picked for it (the monitor's scale rounded up), then laid on the
        // monitor: moving it by a whole number of that texture's pixels moves the glyphs without resampling them.
        const grid = text.get_resource_scale() || 1;
        text.translation_y = Math.round(inkOffset(label) * grid) / grid;
    };
    const ids = [
        [text, text.connect('notify::text', apply)],
        [text, text.connect('notify::allocation', apply)],
        [label, label.connect('style-changed', apply)],
        [label, label.connect('notify::mapped', apply)],
    ];
    // A destroyed container unmaps the label after it has taken its text away: nothing is left to centre then, and the
    // handlers (`apply` reads the text actor) must not run any more.
    const destroyId = label.connect('destroy', () => {
        for (const [obj, id] of ids)
            obj.disconnect(id);
        label.disconnect(destroyId);
    });
}
