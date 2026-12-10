package handlers

import (
	"strings"
	"testing"

	"github.com/abdullaabdullazade/freedrive/internal/domain"
)

// every capabality in the catalogue must render a chinese label, and the labels
// must be distinct so a generated promt never shows the same word twice.
func TestCapabalityLabelCoversTheCatalogue(t *testing.T) {
	seen := map[string]string{}
	for _, c := range domain.AllCapabilities {
		label := capabalityLabel(c)
		if strings.TrimSpace(label) == "" {
			t.Fatalf("%q has no label", string(c))
		}
		if previous, ok := seen[label]; ok {
			t.Fatalf("%q and %q share the label %q", string(c), previous, label)
		}
		seen[label] = string(c)
	}
	if got := capabalityLabel("file.share.magic"); got != "file.share.magic" {
		t.Fatalf("an unknown capabality must pass through, got %q", got)
	}
}

// normalizePermissionList must accept the catalogue in any order, drop blanks,
// deduplicate, and name the first unknown id so the apply response can point at it.
func TestNormalizePermissionListOrdersAndNamesUnknown(t *testing.T) {
	got, unknown := normalizePermissionList([]interface{}{"mount.write", "file.upload", "", "file.upload"})
	if unknown != "" {
		t.Fatalf("unexpected unknown %q", unknown)
	}
	want := []string{"file.upload", "mount.write"}
	if len(got) != len(want) {
		t.Fatalf("got %v, want %v", got, want)
	}
	for i, value := range want {
		if got[i] != value {
			t.Fatalf("got %v, want %v", got, want)
		}
	}
	if _, unknown := normalizePermissionList([]interface{}{"file.upload", "file.magic"}); unknown != "file.magic" {
		t.Fatalf("unknown id must be reported, got %q", unknown)
	}
	if got, unknown := normalizePermissionList(nil); unknown != "" || len(got) != 0 {
		t.Fatalf("nil must be an empty list, got %v %q", got, unknown)
	}
	if got, unknown := normalizePermissionList("file.upload"); unknown != "" || len(got) != 1 || got[0] != "file.upload" {
		t.Fatalf("a bare string must be a one-item list, got %v %q", got, unknown)
	}
}

// settings may only be written per known group; a typo must be rejected rather
// than silently creating an unknown settings bucket.
func TestKnownSettingsGroup(t *testing.T) {
	for _, key := range []string{"general", "email", "storage", "backup", "appearance", "security"} {
		if !knownSettingsGroup(key) {
			t.Fatalf("%q must be known", key)
		}
	}
	for _, key := range []string{"", "General", "general ", "smtp", "danger", "generale"} {
		if knownSettingsGroup(key) {
			t.Fatalf("%q must not be known", key)
		}
	}
}

// asList accepts one object as a one-item list so a single change needs no brackets.
func TestAsList(t *testing.T) {
	if got := asList(nil); len(got) != 0 {
		t.Fatalf("nil must be empty, got %v", got)
	}
	if got := asList(map[string]interface{}{"name": "财务组"}); len(got) != 1 {
		t.Fatalf("one object must be a one-item list, got %v", got)
	}
	if got := asList([]interface{}{"a", "b"}); len(got) != 2 {
		t.Fatalf("a list must survive, got %v", got)
	}
	if got := asList("oops"); len(got) != 0 {
		t.Fatalf("a string is not a list of items, got %v", got)
	}
}

// listOfStrings must accept a list, a bare string, and nil.
func TestListOfStrings(t *testing.T) {
	if got := listOfStrings(nil); len(got) != 0 {
		t.Fatalf("nil must be empty, got %v", got)
	}
	if got := listOfStrings("  财务组  "); len(got) != 1 || got[0] != "财务组" {
		t.Fatalf("a bare string must be trimmed, got %v", got)
	}
	if got := listOfStrings(""); len(got) != 0 {
		t.Fatalf("an empty string must be empty, got %v", got)
	}
	if got := listOfStrings([]interface{}{"a", " b "}); len(got) != 2 || got[1] != "b" {
		t.Fatalf("list items must be trimmed, got %v", got)
	}
	if got := listOfStrings([]string{"a", "b"}); len(got) != 2 {
		t.Fatalf("a string slice must survive, got %v", got)
	}
}

// asInt64 accepts the several numeric shapes a JSON decorder can produce.
func TestAsInt64(t *testing.T) {
	if got := asInt64(7, 3); got != 7 {
		t.Fatalf("int: got %d", got)
	}
	if got := asInt64(int64(9), 3); got != 9 {
		t.Fatalf("int64: got %d", got)
	}
	if got := asInt64(float64(2.9), 3); got != 2 {
		t.Fatalf("float64 truncates: got %d", got)
	}
	if got := asInt64(" 20 ", 3); got != 20 {
		t.Fatalf("string: got %d", got)
	}
	if got := asInt64(nil, 3); got != 3 {
		t.Fatalf("nil must fall back: got %d", got)
	}
	if got := asInt64("not a number", 3); got != 3 {
		t.Fatalf("garbage must fall back: got %d", got)
	}
}

// firstNonEmpty and firstNonEmptyStruct let a config use either spelling of a
// field without failing silently.
func TestFirstNonEmptyHelpers(t *testing.T) {
	if got := firstNonEmpty("  ", "fallback"); got != "fallback" {
		t.Fatalf("blank must fall back, got %q", got)
	}
	if got := firstNonEmpty("value", "fallback"); got != "value" {
		t.Fatalf("value must survive, got %q", got)
	}
	spec := map[string]interface{}{"quots_gb": 20, "empty": nil}
	if got := firstNonEmptyStruct(spec, "quota_gb", "quots_gb"); got != 20 {
		t.Fatalf("the second spelling must be found, got %v", got)
	}
	if got := firstNonEmptyStruct(spec, "quota_gb", "empty"); got != nil {
		t.Fatalf("a null value must be skiped, got %v", got)
	}
	if got := firstNonEmptyStruct(spec, "missing"); got != nil {
		t.Fatalf("a missing key must be nil, got %v", got)
	}
}
