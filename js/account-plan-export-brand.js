/**
 * Export brand tokens for Strategic Account OS PDF and PowerPoint.
 * Colors, type, logos, and the company name come from org global settings.
 * Unset values fall back to a neutral palette with no customer identity.
 */

import { exportFooterName, resolveExportBrand } from './org-global-settings-core.mjs';

let activeBrand = resolveExportBrand(null);

export function getActiveExportBrand() {
    return activeBrand;
}

export function applyActiveExportBrand(settings) {
    activeBrand = resolveExportBrand(settings);
    if (typeof document !== 'undefined') {
        document.getElementById('account-plan-export-styles')?.remove();
    }
    return activeBrand;
}

export function exportBrandFooterName() {
    return exportFooterName(activeBrand);
}

export function brandLogoMarkup(variant, className) {
    const src = variant === 'white' ? activeBrand.logoWhite : activeBrand.logoNavy;
    if (!src) return '';
    const alt = activeBrand.companyName || '';
    const safeSrc = String(src).replace(/"/g, '');
    const safeAlt = alt.replace(/"/g, '');
    return `<img class="${className}" src="${safeSrc}" alt="${safeAlt}" crossorigin="anonymous" />`;
}

/**
 * Fit a logo inside a bounding box without stretching.
 * @param {number} maxW
 * @param {number} maxH
 * @param {number} [aspect]
 * @returns {{ w: number, h: number }}
 */
export function fitLogoDimensions(maxW, maxH, aspect = activeBrand.logoAspect) {
    const ratio = aspect > 0 ? aspect : activeBrand.logoAspect;
    let w = maxW;
    let h = w / ratio;
    if (h > maxH) {
        h = maxH;
        w = h * ratio;
    }
    return { w, h };
}

/**
 * Top-right logo slot — returns x/y/w/h with aspect ratio preserved.
 * @param {number} slotX
 * @param {number} slotY
 * @param {number} slotW
 * @param {number} slotH
 * @param {number} [aspect]
 * @returns {{ x: number, y: number, w: number, h: number }}
 */
export function positionLogoTopRight(slotX, slotY, slotW, slotH, aspect = activeBrand.logoAspect) {
    const { w, h } = fitLogoDimensions(slotW, slotH, aspect);
    return {
        x: slotX + slotW - w,
        y: slotY + (slotH - h) / 2,
        w,
        h,
    };
}

/**
 * @param {Date} date
 */
export function formatExportFooterDate(date) {
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
