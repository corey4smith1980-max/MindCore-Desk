'use strict';

const PLAINAPP_SECTION = {
    id: 'mindcore-desk',
    label: 'MindCore-Desk Control',
    icon: 'smartphone',
    pages: [
        // Control Hub
        { page: 'mindcore-desk-home', section: 'mindcore-desk', group: 'Control Hub', href: '/mindcore-desk', label: 'Control Hub', icon: 'smartphone', core: true, keywords: 'mindcore-desk android hub overview mobile phone' },
        { page: 'agent-updates', section: 'mindcore-desk', group: 'Control Hub', href: '/agent-updates', label: 'Agent Updates', icon: 'system_update', keywords: 'agent updates apk push publish android ios release version admin' },
        { page: 'mindcore-desk-search', section: 'mindcore-desk', group: 'Control Hub', href: '/mindcore-desk/search', label: 'Global Search', icon: 'search', core: true, keywords: 'search notes messages contacts files apps' },

        // Files & Storage
        { page: 'mindcore-desk-files', section: 'mindcore-desk', group: 'Files & Storage', href: '/mindcore-desk/files', label: 'Files Explorer', icon: 'folder_open', core: true, keywords: 'files browse filesystem storage transfer sdcard' },
        { page: 'mindcore-desk-recent', section: 'mindcore-desk', group: 'Files & Storage', href: '/mindcore-desk/files/recent', label: 'Recent Files', icon: 'schedule', keywords: 'recent files downloads uploads' },
        { page: 'mindcore-desk-trash', section: 'mindcore-desk', group: 'Files & Storage', href: '/mindcore-desk/trash', label: 'Trash Bin', icon: 'delete', keywords: 'trash recycle restore deleted files' },
        { page: 'mindcore-desk-appfiles', section: 'mindcore-desk', group: 'Files & Storage', href: '/mindcore-desk/files/apps', label: 'App Files', icon: 'apps', keywords: 'application data obb cache files' },
        { page: 'mindcore-desk-downloads', section: 'mindcore-desk', group: 'Files & Storage', href: '/mindcore-desk/downloads', label: 'Downloads', icon: 'file_download', keywords: 'downloads incoming manager' },
        { page: 'mindcore-desk-shares', section: 'mindcore-desk', group: 'Files & Storage', href: '/mindcore-desk/shares', label: 'Shares', icon: 'share', keywords: 'public share links private download' },
        { page: 'mindcore-desk-favorites', section: 'mindcore-desk', group: 'Files & Storage', href: '/mindcore-desk/favorites', label: 'Favorites', icon: 'star', keywords: 'favorite aliases bookmarks folders' },

        // Media & Creative
        { page: 'mindcore-desk-images', section: 'mindcore-desk', group: 'Media & Creative', href: '/mindcore-desk/images', label: 'Photos & Images', icon: 'photo_library', core: true, keywords: 'photos gallery images pictures exif' },
        { page: 'mindcore-desk-videos', section: 'mindcore-desk', group: 'Media & Creative', href: '/mindcore-desk/videos', label: 'Videos', icon: 'movie', core: true, keywords: 'videos movies mp4 stream player' },
        { page: 'mindcore-desk-audios', section: 'mindcore-desk', group: 'Media & Creative', href: '/mindcore-desk/audios', label: 'Audio & Music', icon: 'library_music', core: true, keywords: 'music songs mp3 playlists audio player' },
        { page: 'mindcore-desk-docs', section: 'mindcore-desk', group: 'Media & Creative', href: '/mindcore-desk/docs', label: 'Documents', icon: 'description', keywords: 'pdf word docs documents text reader' },
        { page: 'mindcore-desk-image-editor', section: 'mindcore-desk', group: 'Media & Creative', href: '/mindcore-desk/image-editor', label: 'Image Editor', icon: 'edit', keywords: 'crop annotate filter image editor pixi' },
        { page: 'mindcore-desk-dlna', section: 'mindcore-desk', group: 'Media & Creative', href: '/mindcore-desk/dlna', label: 'DLNA TV Cast', icon: 'cast', keywords: 'dlna cast tv screen stream chromecast' },

        // Communications
        { page: 'mindcore-desk-messages', section: 'mindcore-desk', group: 'Communications', href: '/mindcore-desk/messages', label: 'Messages (SMS)', icon: 'sms', core: true, keywords: 'sms messages text threads conversations' },
        { page: 'mindcore-desk-calls', section: 'mindcore-desk', group: 'Communications', href: '/mindcore-desk/calls', label: 'Calls & Dialer', icon: 'call', core: true, keywords: 'call logs history dial dialer phone' },
        { page: 'mindcore-desk-contacts', section: 'mindcore-desk', group: 'Communications', href: '/mindcore-desk/contacts', label: 'Contacts', icon: 'contacts', core: true, keywords: 'address book phonebook contacts vcard' },
        { page: 'mindcore-desk-chat', section: 'mindcore-desk', group: 'Communications', href: '/mindcore-desk/chat', label: 'Device Chat & Channels', icon: 'forum', keywords: 'chat e2ee p2p channels instant message' },
        { page: 'mindcore-desk-notifications', section: 'mindcore-desk', group: 'Communications', href: '/mindcore-desk/notifications', label: 'Notifications Stream', icon: 'notifications_active', keywords: 'push alerts live notifications phone' },

        // Productivity & Tools
        { page: 'mindcore-desk-notes', section: 'mindcore-desk', group: 'Productivity & Tools', href: '/mindcore-desk/notes', label: 'Markdown Notes', icon: 'sticky_note_2', core: true, keywords: 'notes markdown codemirror memo write' },
        { page: 'mindcore-desk-feeds', section: 'mindcore-desk', group: 'Productivity & Tools', href: '/mindcore-desk/feeds', label: 'RSS Feeds', icon: 'rss_feed', keywords: 'rss atom feeds articles reader' },
        { page: 'mindcore-desk-clipboard', section: 'mindcore-desk', group: 'Productivity & Tools', href: '/mindcore-desk/clipboard', label: 'Clipboard Sync', icon: 'content_paste', keywords: 'clipboard copy paste sync history' },
        { page: 'mindcore-desk-screen-mirror', section: 'mindcore-desk', group: 'Productivity & Tools', href: '/mindcore-desk/screen-mirror', label: 'Screen Mirror', icon: 'screen_share', core: true, keywords: 'screen mirror live display remote control touch' },
        { page: 'mindcore-desk-pomodoro', section: 'mindcore-desk', group: 'Productivity & Tools', href: '/mindcore-desk/pomodoro', label: 'Pomodoro Timer', icon: 'timer', keywords: 'pomodoro focus timer interval clock' },
        { page: 'mindcore-desk-sound-meter', section: 'mindcore-desk', group: 'Productivity & Tools', href: '/mindcore-desk/sound-meter', label: 'Sound Meter', icon: 'graphic_eq', keywords: 'sound noise decibel db ambient mic meter' },
        { page: 'mindcore-desk-qr-history', section: 'mindcore-desk', group: 'Productivity & Tools', href: '/mindcore-desk/qr-history', label: 'QR Scanner History', icon: 'qr_code_scanner', keywords: 'qr barcode scanner history logs' },
        { page: 'mindcore-desk-exchange-rate', section: 'mindcore-desk', group: 'Productivity & Tools', href: '/mindcore-desk/exchange-rate', label: 'Exchange Rates', icon: 'currency_exchange', keywords: 'currency exchange rates forex money' },

        // Device & Network
        { page: 'mindcore-desk-apps', section: 'mindcore-desk', group: 'Device & Network', href: '/mindcore-desk/apps', label: 'Apps & Packages', icon: 'apps', core: true, keywords: 'installed apps apk download packages android' },
        { page: 'mindcore-desk-nearby', section: 'mindcore-desk', group: 'Device & Network', href: '/mindcore-desk/nearby', label: 'Nearby Discovery', icon: 'radar', keywords: 'mdns ble wifi aware local network discovery' },
        { page: 'mindcore-desk-tags', section: 'mindcore-desk', group: 'Device & Network', href: '/mindcore-desk/tags', label: 'Tags & Key-Value', icon: 'label', keywords: 'tags labels metadata key value kv store' },
        { page: 'mindcore-desk-access-control', section: 'mindcore-desk', group: 'Device & Network', href: '/mindcore-desk/access-control', label: 'Web Access Control', icon: 'security', keywords: 'security permissions 14 toggles granular access' },
        { page: 'mindcore-desk-sessions', section: 'mindcore-desk', group: 'Device & Network', href: '/mindcore-desk/sessions', label: 'Active Sessions', icon: 'devices_fold', keywords: 'sessions web browsers revoke rename tokens' },
        { page: 'mindcore-desk-device-info', section: 'mindcore-desk', group: 'Device & Network', href: '/mindcore-desk/device-info', label: 'Device Info & Hardware', icon: 'info', keywords: 'specs cpu ram battery storage hardware build' },
        { page: 'mindcore-desk-logs', section: 'mindcore-desk', group: 'Device & Network', href: '/mindcore-desk/logs', label: 'Events & System Logs', icon: 'receipt_long', keywords: 'audit logs logcat crash events errors' },
        { page: 'mindcore-desk-prefs', section: 'mindcore-desk', group: 'Device & Network', href: '/mindcore-desk/prefs', label: 'Preferences & Database', icon: 'tune', keywords: 'settings prefs sqlite developer db export backup' },
    ],
};

const PLAINAPP_PANEL_ENTRY = {
    key: 'mindcore-desk',
    label: 'MindCore-Desk Control',
    group: 'operations',
    readPermission: 'device.view',
    writePermission: 'device.edit',
};

module.exports = {
    PLAINAPP_SECTION,
    PLAINAPP_PANEL_ENTRY,
};
