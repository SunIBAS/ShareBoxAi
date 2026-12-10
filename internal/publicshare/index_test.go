package publicshare

import (
	"os"
	"path/filepath"
	"testing"
)

func TestMountIndexSearchVisibilityAndRefresh(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "report.pdf"), []byte("pdf"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "notes.txt"), []byte("notes"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(filepath.Join(root, "photos"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "photos", "cat.png"), []byte("png"), 0o644); err != nil {
		t.Fatal(err)
	}

	previous := Get()
	t.Cleanup(func() {
		mu.Lock()
		current = previous
		mu.Unlock()
		indexMu.Lock()
		mountIndexes = map[string]*mountIndex{}
		indexMu.Unlock()
	})

	mounts := []Mount{{
		ID: "public", Name: "Team", Path: root, Enabled: true,
		Mode: ModeReadOnly, Visibility: VisibilityPublic,
	}}
	mu.Lock()
	current = Config{Port: 8080, Language: "zh-CN", Mounts: mounts}
	mu.Unlock()

	hits := Search("", false, "report", "", 10)
	if len(hits) != 1 || hits[0].Path != "report.pdf" || hits[0].MountID != "public" || hits[0].MountName != "Team" {
		t.Fatalf("unexpected public search hits: %+v", hits)
	}
	if hits := Search("", false, "REPORT", "", 10); len(hits) != 1 {
		t.Fatalf("search should ignore case, got %+v", hits)
	}
	if hits := Search("", false, "missing", "", 10); len(hits) != 0 {
		t.Fatalf("expected no hits, got %+v", hits)
	}

	dirHits := Search("", false, "photos", "Folders", 10)
	if len(dirHits) != 1 || !dirHits[0].IsDir || dirHits[0].Path != "photos" {
		t.Fatalf("expected the photos folder, got %+v", dirHits)
	}
	if hits := Search("", false, "report", "Photos", 10); len(hits) != 0 {
		t.Fatalf("type filter should exclude a PDF from Photos, got %+v", hits)
	}
	if hits := Search("", false, "cat", "Photos", 10); len(hits) != 1 {
		t.Fatalf("expected the image inside a subfolder, got %+v", hits)
	}

	// A restricted mount stays hidden from visitors and from other accounts.
	mu.Lock()
	current = Config{Port: 8080, Language: "zh-CN", Mounts: []Mount{{
		ID: "private", Name: "Private", Path: root, Enabled: true,
		Mode: ModeReadOnly, Visibility: VisibilityRestricted, UserIDs: []string{"alice"},
	}}}
	mu.Unlock()
	if hits := Search("", false, "report", "", 10); len(hits) != 0 {
		t.Fatalf("visitors must not see a restricted mount, got %+v", hits)
	}
	if hits := Search("mallory", false, "report", "", 10); len(hits) != 0 {
		t.Fatalf("unlisted accounts must not see a restricted mount, got %+v", hits)
	}
	if hits := Search("alice", false, "report", "", 10); len(hits) != 1 {
		t.Fatalf("listed account should see the restricted mount, got %+v", hits)
	}

	// A write through the mount API invalidates the index, so the new file is
	// searchable on the next query.
	if err := os.WriteFile(filepath.Join(root, "budget.xlsx"), []byte("xlsx"), 0o644); err != nil {
		t.Fatal(err)
	}
	InvalidateMount("private")
	if hits := Search("alice", false, "budget", "", 10); len(hits) != 1 || hits[0].Path != "budget.xlsx" {
		t.Fatalf("expected the freshly uploaded file, got %+v", hits)
	}
}
