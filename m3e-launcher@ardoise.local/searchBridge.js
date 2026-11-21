// Copyright (C) 2026 Maxime Allanic. GPL-2.0-or-later.
//
// The launcher's search: the Shell's own SearchResultsView (apps, GNOME search providers, remote providers: same
// code, same settings as the overview). Providers that extensions register with the Shell's search controller
// (Main.overview.searchController.addProvider: Google Hub's, for one) are mirrored: a SearchResultsView stores its
// display on the provider object (`provider.display`), so one provider instance cannot sit in two views. Each
// mirrored provider is therefore a Proxy that forwards every call to the real provider but keeps its own `display`
// and `searchInProgress`. The list of the Shell's providers is read when the launcher opens (sync()), from the
// controller's private `_searchResults._providers` (no public accessor in Shell 51).
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {findDescendant} from './tree.js';
import * as Search from 'resource:///org/gnome/shell/ui/search.js';

const OWN = new Set(['display', 'searchInProgress']);

function mirror(provider) {
    const own = {display: null, searchInProgress: false};
    return new Proxy(provider, {
        get(target, key) {
            if (OWN.has(key))
                return own[key];
            const value = Reflect.get(target, key, target);
            return typeof value === 'function' ? value.bind(target) : value;
        },
        set(target, key, value) {
            if (OWN.has(key))
                own[key] = value;
            else
                Reflect.set(target, key, value, target);
            return true;
        },
    });
}

export class SearchBridge {
    constructor() {
        this.view = new Search.SearchResultsView();
        this._mirrors = new Map(); // real provider -> mirror registered in this.view
        // The results view sizes its grids from the width it is given. Left to the default (automatic) horizontal
        // scrolling, the view is as wide as its content: one tile, which GridSearchResults counts as zero columns
        // (columnsForWidth) and then shows no result. NEVER makes the content as wide as the launcher. The scroll view is
        // found by type through the public child list, not through a private field of SearchResultsView.
        const scroll = findDescendant(this.view, a => a instanceof St.ScrollView);
        if (scroll)
            scroll.hscrollbar_policy = St.PolicyType.NEVER;
        else
            throw new Error('m3e-launcher: no St.ScrollView in the Shell search results view (search.js changed?)');
    }

    // Brings the mirrored providers in line with those the extensions registered in the Shell's own view.
    sync() {
        const shellView = Main.overview.searchController?._searchResults;
        const wanted = new Set((shellView?._providers ?? []).filter(p => !p.isRemoteProvider && p.id !== 'applications'));
        for (const [real, copy] of this._mirrors) {
            if (!wanted.has(real)) {
                this.view._unregisterProvider(copy);
                this._mirrors.delete(real);
            }
        }
        for (const real of wanted) {
            if (this._mirrors.has(real))
                continue;
            const copy = mirror(real);
            this._mirrors.set(real, copy);
            this.view._registerProvider(copy);
        }
    }

    destroy() {
        for (const copy of this._mirrors.values())
            this.view._unregisterProvider(copy);
        this._mirrors.clear();
        this.view.destroy();
    }
}
