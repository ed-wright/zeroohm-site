# The checks of our sites

Every page of this site is opened in a browser and checked for faults that shut people out, break a promise of the privacy page or leave out what UK law asks for. `audit.mjs` lists the checks at its top. GitHub runs them at each change, and once a week it also looks at the site as it is on the internet.

    cd checks
    npm ci              # once
    npm run check       # about 15 seconds
    npm run tighten     # after a mend, a new page or a new check
    npm run prove       # tests the tests
    npm run live        # the site on the internet

**It only gets stricter.** `levels.json` holds the pages, the checks and the faults that are known. A new fault, a page that is gone or a check that is gone fails. Something better fails too, until `npm run tighten` has written it down, so that it can't slip back. The file can't be loosened by hand either: it is compared with the one on `main`, and so are the texts that `site.json` asks for.

**A check says no, and you are sure that it is wrong?** Mend the check in `audit.mjs`, together with an example in `prove.mjs`. Don't take it out.

**What these checks can't see:** whether a description of a picture is a good one, whether the words are easy to understand, and how the page feels with a real screen reader. Go through a new page by hand for that.

**A new site** takes this folder and `.github/workflows/site.yml` as they are, its own `site.json`, and no `levels.json`: the first `npm run tighten` writes one. In the repository's settings, under Pages, the source has to be "GitHub Actions", or GitHub publishes without waiting for the checks. This folder in `tinsnail-site` is the one that the other sites copy: change a check here first.

GitHub stops the weekly run when nothing has changed in the repository for 60 days. It can be started again under Actions.
