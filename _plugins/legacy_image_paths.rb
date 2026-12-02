require "cgi"
require "set"
require "uri"

module ScienceOfGiftsLegacyImages
  TAG = /<!--[\s\S]*?-->|<(script|style)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>[\s\S]*?<\/\1\s*>|<(img|source)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/i
  SRC = /(?<=\s)src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i
  SRCSET = /(?<=\s)srcset\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i
  FORMATS = %w[.webp .jpg .jpeg .png].freeze

  def self.asset(value, base)
    return unless value && !value.empty?

    url = URI.join(base, CGI.unescapeHTML(value))
    path = URI::DEFAULT_PARSER.unescape(url.path)
    return unless url.host == base.host && path.start_with?("/assets/") &&
      FORMATS.include?(File.extname(path).downcase)

    [url, path]
  rescue URI::InvalidURIError
    nil
  end

  def self.rewrite(html, base, files)
    html.gsub(TAG) do |tag|
      kind = Regexp.last_match(2)&.downcase
      next tag unless kind

      if kind == "source"
        value = tag.match(SRCSET)&.captures&.compact&.first
        candidate = asset(value, base)
        next candidate && !files.include?(candidate.last) ? "" : tag
      end

      tag.sub(SRC) do |attribute|
        value = Regexp.last_match.captures.compact.first
        url, path = asset(value, base)
        next attribute unless path && !files.include?(path)

        stem = path.delete_suffix(File.extname(path))
        replacement = FORMATS.map { |extension| stem + extension }.find { |file| files.include?(file) }
        next attribute unless replacement

        url.path = URI::DEFAULT_PARSER.escape(replacement)
        target = url.request_uri
        target += "##{url.fragment}" if url.fragment
        %(src="#{CGI.escapeHTML(target)}")
      end
    end
  end
end

Jekyll::Hooks.register :site, :pre_render do |site|
  site.instance_variable_set(:@legacy_asset_paths, site.static_files.map(&:relative_path).to_set)
end

Jekyll::Hooks.register [:pages, :documents], :post_render do |document|
  next unless document.data["legacy_layout"] && document.output_ext == ".html"

  base = URI.join(document.site.config.fetch("url"), document.url)
  files = document.site.instance_variable_get(:@legacy_asset_paths)
  document.output = ScienceOfGiftsLegacyImages.rewrite(document.output, base, files)
end
