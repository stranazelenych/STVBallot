MARKDOWN ?= pandoc -f markdown -t html --wrap=none
# Indents the page inside <main> and lists inside lists.
INDENT = awk '{ c = gsub(/<\/(ul|ol)>/, "&"); o = gsub(/<(ul|ol)[ >]/, "&"); \
	if (c > o) d -= 2 * (c - o); printf "%*s%s\n", 4 + d, "", $$0; if (o > c) d += 2 * (o - c) }'

%.html : FORCE
	cat header.template > $@
	$(MARKDOWN) $(@:.html=).md | $(INDENT) >> $@
	cat footer.template >> $@

.PHONY: all

all: $(patsubst %.md,%.html,$(wildcard *.md))

.PHONY: clean
clean:
	- rm *.html
FORCE:

.PHONY: install
install: all
	mkdir -p ../app/doc
	cp *.html ../app/doc
