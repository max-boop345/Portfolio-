.PHONY: test verify serve

test:
	@status=0; python3 scripts/check_site.py || status=1; python3 scripts/agent_docs.py verify --root . || status=1; exit $$status

verify:
	python3 scripts/agent_docs.py verify --root .

serve:
	python3 -m http.server 8000
