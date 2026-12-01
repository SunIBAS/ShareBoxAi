package handlers

import (
	"net/http"

	"github.com/abdullaabdullazade/freedrive/internal/adminsettings"
	"github.com/abdullaabdullazade/freedrive/internal/publicshare"
)

// PublicConfig exposes only the default UI language; no private admin settings.
func PublicConfig(w http.ResponseWriter, r *http.Request) {
	language := adminsettings.ExplicitLanguage()
	if language == "" {
		language = publicshare.Get().Language
	}
	if language == "" {
		language = adminsettings.DefaultLanguage()
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]string{"language": language})
}
