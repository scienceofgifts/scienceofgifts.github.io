# frozen_string_literal: true

module CssBundle
  SHARED_SOURCES = [
    "assets/pilot/pilot.css",
    "assets/unified/fonts.css",
    "assets/unified/design.css",
    "assets/unified/compatibility.css",
    "assets/unified/components.css",
    "assets/unified/bulk.css"
  ].freeze

  def self.minify(css)
    css
      .gsub(%r{/\*.*?\*/}m, "")
      .gsub(/\s+/, " ")
      .gsub(/\s*([{}:;,])\s*/, '\1')
      .gsub(";}", "}")
      .strip
  end

  def self.build(site)
    out_dir = File.join(site.dest, "assets", "unified")
    FileUtils.mkdir_p(out_dir)

    shared_css = SHARED_SOURCES.filter_map do |rel|
      path = File.join(site.source, rel)
      minify(File.read(path, encoding: "UTF-8")) if File.file?(path)
    end.join("\n")
    File.write(File.join(out_dir, "site.min.css"), shared_css, encoding: "UTF-8")

    %w[approved-guide.css discovery.css].each do |name|
      src = File.join(site.source, "assets", "unified", name)
      next unless File.file?(src)

      min_name = name.sub(/\.css\z/, ".min.css")
      File.write(File.join(out_dir, min_name), minify(File.read(src, encoding: "UTF-8")), encoding: "UTF-8")
    end
  end
end

Jekyll::Hooks.register :site, :post_write do |site|
  CssBundle.build(site)
end
