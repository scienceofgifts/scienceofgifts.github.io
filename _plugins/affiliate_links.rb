require "cgi"
require "uri"

module ScienceOfGiftsAffiliateLinks
  AMAZON = %w[amazon.com www.amazon.com smile.amazon.com].freeze
  ETSY = %w[etsy.com www.etsy.com].freeze
  AWIN = %w[awin1.com www.awin1.com].freeze
  SHORT_AMAZON = %w[amzn.to a.co].freeze
  ETSY_LISTING = %r{/(?:[^/]+/)?listing/(\d+)(?:/|\z)}
  ATTRIBUTE_VALUE = /"[^"]*"|'[^']*'|[^\s"'=<>\x60]+/
  TAG = /<!--[\s\S]*?-->|<(script|style)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>[\s\S]*?<\/\1\s*>|<a\b((?:[^"'<>]|"[^"]*"|'[^']*')*)>/i
  ATTRIBUTE = /[^\s"'<>\/=]+(?:\s*=\s*#{ATTRIBUTE_VALUE})?/

  def self.affiliate_url(value, settings)
    return [value, false] unless value.match?(/\Ahttps?:\/\//i)

    url = URI.parse(value)
    host = url.host&.downcase
    return [value, false] if url.userinfo
    return [value, true] if SHORT_AMAZON.include?(host)

    if AMAZON.include?(host)
      parts = url.query.to_s.split("&").reject(&:empty?)
      parts.reject! do |part|
        URI.decode_www_form_component(part.split("=", 2).first).casecmp?("tag")
      end
      parts << "tag=#{URI.encode_www_form_component(settings.fetch('amazon').fetch('tracking_id'))}"
      url.query = parts.join("&")
      return [url.to_s, true]
    end

    if AWIN.include?(host)
      target = URI.decode_www_form(url.query.to_s).to_h.fetch("ued", "")
      destination = URI.parse(target)
      return [value, false] unless ETSY.include?(destination.host&.downcase)

      url = destination
      host = url.host.downcase
    end

    etsy = settings.fetch("etsy")
    endpoint = URI.parse(etsy.fetch("endpoint"))
    if host == endpoint.host && url.path == endpoint.path
      destination = URI.parse(URI.decode_www_form(url.query.to_s).to_h.fetch("murl", ""))
      return [value, true, unavailable_listing(destination, etsy)]
    end
    return [value, false] unless ETSY.include?(host) && !url.userinfo &&
      %w[http https].include?(url.scheme) && url.path.match?(ETSY_LISTING)

    endpoint.query = URI.encode_www_form("id" => etsy.fetch("publisher_id"),
      "mid" => etsy.fetch("merchant_id"), "murl" => url.to_s)
    [endpoint.to_s, true, unavailable_listing(url, etsy)]
  rescue URI::InvalidURIError, ArgumentError
    [value, false]
  end

  def self.unavailable_listing(url, settings)
    return unless ETSY.include?(url.host&.downcase)

    id = url.path[ETSY_LISTING, 1]
    message = settings.fetch("unavailable_listings", {})[id]
    [id, message] if message
  end

  def self.rewrite(html, settings)
    html.gsub(TAG) do |tag|
      attributes = Regexp.last_match(2)
      next tag unless attributes

      fields = attributes.scan(ATTRIBUTE)
      href = attribute(fields, "href")
      next tag unless href

      url, affiliate, unavailable = affiliate_url(value(fields[href]), settings)
      next tag unless affiliate

      if unavailable
        id, message = unavailable
        fields.reject! { |field| field.match?(/\A(?:href|target|rel)\s*=/i) }
        fields << %(data-affiliate-unavailable="#{CGI.escapeHTML(id)}")
        next %(<a #{fields.join(' ')}><span class="affiliate-status">#{CGI.escapeHTML(message)}</span>)
      end

      rel = attribute(fields, "rel")
      flags = rel ? value(fields[rel]).split : []
      flags = (flags + %w[sponsored nofollow]).uniq { |flag| flag.downcase }
      fields[href] = %(href="#{CGI.escapeHTML(url)}")
      replacement = %(rel="#{CGI.escapeHTML(flags.join(' '))}")
      rel ? fields[rel] = replacement : fields << replacement
      "<a #{fields.join(' ')}>"
    end
  end

  def self.attribute(fields, name)
    fields.index { |field| field.match?(/\A#{name}\s*=/i) }
  end

  def self.value(field)
    CGI.unescapeHTML(field.split("=", 2).last.strip.sub(/\A(["'])(.*)\1\z/m, '\\2'))
  end
end

Jekyll::Hooks.register [:pages, :documents], :post_render do |document|
  next unless document.output_ext == ".html" && document.output&.include?("<a")

  settings = document.site.data.dig("website", "retailers")
  document.output = ScienceOfGiftsAffiliateLinks.rewrite(document.output, settings) if settings
end
