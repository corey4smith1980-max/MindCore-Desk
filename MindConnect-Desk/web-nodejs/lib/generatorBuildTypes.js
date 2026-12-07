'use strict';

/**
 * Canonical product and queue values shared by generator persistence, routes,
 * and build workers. Legacy rows used "agent" / "support-agent" for the old
 * Go Support Agent; they normalize to mindcore-desk-support (template + custom.txt).
 */

const PRODUCT_TYPES = Object.freeze({
    MINDCORE_DESK_SUPPORT: 'mindcore-desk-support',
});

const QUEUED_BUILD_STATUSES = new Set(['queued', 'pending']);

function canonicalProductType(raw) {
    const value = String(raw ?? '').trim().toLowerCase();
    if (
        value === PRODUCT_TYPES.MINDCORE_DESK_SUPPORT
        || value === 'mindcore-desk_support'
        || value === 'support-agent'
        || value === 'support_agent'
        || value === 'agent'
        || value === 'agent-client'
        || value === 'agent_client'
        || value === 'rdclient'
    ) {
        return PRODUCT_TYPES.MINDCORE_DESK_SUPPORT;
    }
    return null;
}

function normalizeProductType(raw, fallback = PRODUCT_TYPES.MINDCORE_DESK_SUPPORT) {
    return canonicalProductType(raw)
        || canonicalProductType(fallback)
        || PRODUCT_TYPES.MINDCORE_DESK_SUPPORT;
}

function isProductType(raw, expected) {
    return normalizeProductType(raw) === expected;
}

function parseBundleBranding(raw) {
    if (!raw) return {};
    if (typeof raw === 'object') return raw;
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
        return {};
    }
}

/** True for template-generator (v2) rows; false for leftover pre-migration pages. */
function isMindCore-DeskSupportBundle(row) {
    const branding = parseBundleBranding(row?.branding);
    return branding.sku === 'mindcore-desk-support'
        || branding.generator_kind === 'mindcore-desk-support'
        || Number(branding.generator_version) >= 2;
}

function isQueuedBuildStatus(status) {
    return QUEUED_BUILD_STATUSES.has(String(status ?? '').trim().toLowerCase());
}

function normalizeBuildStatus(status, fallback = 'queued') {
    const value = String(status ?? '').trim().toLowerCase();
    if (isQueuedBuildStatus(value)) return 'queued';
    return value || fallback;
}

module.exports = {
    PRODUCT_TYPES,
    QUEUED_BUILD_STATUSES,
    normalizeProductType,
    isProductType,
    isMindCore-DeskSupportBundle,
    isQueuedBuildStatus,
    normalizeBuildStatus,
};
