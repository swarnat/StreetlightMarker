.PHONY: release

BRANCH := master
TAG    := v$(patsubst v%,%,$(VERSION))

# Usage: make release VERSION=0.9.0
# Bumps package.json, commits, creates tag vX.Y.Z and pushes both.
# The pushed tag triggers .github/workflows/release.yml.
release:
	@test -n "$(VERSION)" || { echo "Usage: make release VERSION=X.Y.Z"; exit 1; }
	@echo "$(TAG)" | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+$$' || { echo "Invalid VERSION '$(VERSION)', expected X.Y.Z"; exit 1; }
	@test "$$(git rev-parse --abbrev-ref HEAD)" = "$(BRANCH)" || { echo "Not on $(BRANCH)"; exit 1; }
	@test -z "$$(git status --porcelain)" || { echo "Working tree not clean"; exit 1; }
	@! git rev-parse -q --verify "refs/tags/$(TAG)" >/dev/null || { echo "Tag $(TAG) already exists"; exit 1; }
	git fetch origin $(BRANCH) --tags
	@test "$$(git rev-parse HEAD)" = "$$(git rev-parse origin/$(BRANCH))" || { echo "Local $(BRANCH) differs from origin/$(BRANCH)"; exit 1; }
	npm test
	npm version "$(patsubst v%,%,$(VERSION))" --no-git-tag-version --allow-same-version
	git add package.json package-lock.json
	git diff --cached --quiet || git commit -m "Release $(TAG)"
	git tag -a "$(TAG)" -m "Release $(TAG)"
	git push origin $(BRANCH)
	git push origin "$(TAG)"
	@echo "Released $(TAG) – GitHub Actions builds the release."
