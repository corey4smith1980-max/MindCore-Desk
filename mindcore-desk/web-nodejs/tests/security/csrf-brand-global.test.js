const fs = require('fs');
const path = require('path');

describe('MindCoreDesk CSRF bootstrap globals', () => {
    const viewsDir = path.join(__dirname, '..', '..', 'views');
    const templates = [
        'login.ejs',
        'desktop-login.ejs',
        'rdclient-login.ejs',
        path.join('layouts', 'base.ejs'),
        path.join('layouts', 'main.ejs')
    ];

    test.each(templates)('%s assigns the valid MindCoreDesk global', (template) => {
        const source = fs.readFileSync(path.join(viewsDir, template), 'utf8');

        expect(source).not.toMatch(/window\\.MindCoreDesk\\s*=\\s*window\\.MindCore-Desk\\s*=/);
        expect(source).toMatch(/window\\.MindCoreDesk\\s*=\\s*\\{/);
        expect(source).toContain('csrfToken:');
    });
});
