# zeroohm.co.uk

The website of ZeroOhm Ltd: one page of plain HTML and CSS.

GitHub Pages publishes the `main` branch at each push, once the checks have passed. There is no build step. `CNAME` holds the domain.

GitHub checks the page at each change: accessibility, the company's details, no cookies, nothing from other servers, no dead links. Run the checks before you push: `cd checks && npm ci && npm run check`. They only get stricter: `checks/README.md` says how. The folder is a copy of the one in `tinsnail-site`, apart from `site.json` and `levels.json`.
