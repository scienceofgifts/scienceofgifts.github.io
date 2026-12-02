require "cgi"
require "uri"

# Separate numbered source entries before Markdown rendering. Liquid assembles the
# rendered prose with product metadata, so internal links and includes survive.
module ApprovedGuide
  BOUNDARY = /<!--\s*guide-pick:\s*(\d+)\s*-->|\{%\s*include\s+(?:unified\/numbered-recommendation\.html\s+rank=(\d+)|items\/item(\d+)\.html)\s*%\}/
  MARKER = "<!--sog-guide-block-->"
  LEGACY_QUOTE = /<div class="quote">\s*<div class="first-line">(.*?)<\/div>\s*<div class="author">(.*?)<\/div>\s*<\/div>/m

  INLINE_ITEM = %r{<div class="number">(\d+)\.</div>\s*<h2[^>]*>(.*?)</h2>\s*<div class="item">(.*?)</div>}m
  BUYER_HEADING = /^## (.+?) \{#H2\}[ \t]*$/
  FINAL_HEADING = /^## (.+?) \{#H3\}[ \t]*$/
  FAQ_BOUNDARY = /<!--\s*guide-faq\s*-->|\{%\s*include faq\.html\s*%\}/
  LEGACY_CHROME = %r{\{%\s*include\s+(?:contents|tipbox(?:-2)?|share-this|share-bottom|suggested/[^\s%]+)\.html\s*%\}}
  LEGACY_END = /\{%\s*include post-article(?:-2)?\.html\s*%\}/
  CURATOR_TIP_BLOCK = /<!--\s*curator-tip(?::\s*([^>\n]+?))?\s*-->(.*?)<!--\s*\/curator-tip\s*-->/m
  BULB_SVG = '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/></svg>'

  def self.format_price_value(value)
    return nil if value.nil? || value == false

    text = value.to_s.strip
    return nil if text.empty? || text.casecmp("false").zero?

    return text if text.match?(/\A(?:from\s+)?(?:\$|US\$|€|£)/i)

    if text.match?(/\A\d+(?:\.\d{1,2})?\z/)
      num = Float(text)
      return num == num.to_i ? "$#{num.to_i}" : "$#{format('%.2f', num)}"
    end

    text
  end

  def self.extract_legacy_price(row)
    return row["priceLabel"] if row["priceLabel"] && !row["priceLabel"].to_s.strip.empty?
    return nil unless row["source"] == "scienceofgifts"

    buy_text = row["buy-text"]
    return nil unless buy_text.is_a?(String)

    parts = buy_text.split("|", 2).map(&:strip)
    candidate = parts.length > 1 ? parts.last : parts.first
    format_price_value(candidate)
  end

  def self.render_curator_tips(text, site)
    return text unless text.is_a?(String) && text.include?("curator-tip")

    converter = site.find_converter_instance(Jekyll::Converters::Markdown)
    text.gsub(CURATOR_TIP_BLOCK) do
      heading = Regexp.last_match(1)&.strip
      heading = "Curator's Tip" if heading.nil? || heading.empty?
      body_md = Regexp.last_match(2).to_s.strip
      next "" if body_md.empty?

      body_html = converter.convert(body_md).strip
      safe_heading = CGI.escapeHTML(heading)
      %(<aside class="editorial-tip" aria-label="#{safe_heading}">\n  <div class="editorial-tip-head">#{BULB_SVG}<span>#{safe_heading}</span></div>\n  #{body_html}\n</aside>)
    end
  end

  def self.product_uri(value)
    uri = URI.parse(value.to_s)
    uri if uri.is_a?(URI::HTTPS) && !uri.userinfo && uri.port == 443
  rescue URI::InvalidURIError
    nil
  end

  def self.amazon_asin(link, explicit)
    uri = product_uri(link)
    return unless uri && %w[amazon.com www.amazon.com smile.amazon.com].include?(uri.host&.downcase)

    asin = uri.path[%r{/(?:dp|gp/product|gp/aw/d)/([a-z0-9]{10})(?:/|\z)}i, 1]&.upcase
    asin if explicit.nil? || explicit.to_s.strip.upcase == asin
  end

  def self.commerce(item)
    uri = product_uri(item["link"])
    slug = uri.path[%r{\A/products/([a-z0-9]+(?:-[a-z0-9]+)*)/?\z}, 1] if uri&.host == "shop.scienceofgifts.com"
    asin = amazon_asin(item["link"], item["asin"])
    is_amazon = !asin.nil? || item["source"] == "amazon"
    price_label = is_amazon ? nil : (item["priceLabel"] || format_price_value(item["price"]))
    item.merge(
      "storefront_slug" => item["source"] == "scienceofgifts" ? slug : nil,
      "asin" => asin,
      "priceLabel" => price_label,
      "retailers" => Array(item["retailers"]).map do |offer|
        offer_asin = amazon_asin(offer["url"], offer["asin"])
        offer_is_amazon = !offer_asin.nil? || offer["retailer"] == "amazon"
        offer_price = offer_is_amazon ? nil : (offer["priceLabel"] || format_price_value(offer["price"]))
        offer.merge("asin" => offer_asin, "priceLabel" => offer_price)
      end
    )
  end

  def self.adapt(document)
    return unless document.data["layout"] == "approved-gift-guide"

    source = document.content
    data = document.data
    editorial = document.site.data.fetch("guide_editorial", {}).fetch(data["guideEditorial"], {})
    rows = {}
    data.each do |key, value|
      next unless (field = /\Aitem(\d+)-(.+)\z/.match(key))

      (rows[field[1].to_i] ||= {})[field[2]] = value
    end

    ranks = source.scan(BOUNDARY).map { |match| match.compact.first.to_i }
    if ranks.any?
      source = source.gsub(BOUNDARY, "\n\n#{MARKER}\n\n")
    else
      source = source.gsub(INLINE_ITEM) do
        match = Regexp.last_match
        rank = match[1].to_i
        rows[rank] = inline_product(match[2], match[3])
        ranks << rank
        "\n\n#{MARKER}\n\n"
      end
    end
    return adapt_structured(document) if ranks.empty?

    missing = ranks.reject { |rank| rows[rank]&.fetch("headline", nil) }
    if missing.any?
      raise Jekyll::Errors::FatalException, "#{document.relative_path}: Missing guide records for ranks #{missing.join(', ')}"
    end

    data["approved_editorial"] = { "category" => data["guide_section"] }.merge(editorial)
    data["approved_picks"] = ranks.map.with_index do |rank, index|
      id = rank == 1 ? "H1" : "pick-#{rank}"
      row = rows.fetch(rank).merge(editorial.fetch("picks", {}).fetch(id, {}))
      row["priceLabel"] = extract_legacy_price(row) unless row["priceLabel"]
      commerce(row.merge("id" => id, "rank" => index + 1))
    end
    document.content = render_curator_tips(adapt_legacy_body(source, data, editorial), document.site)
  end

  def self.inline_product(title, html)
    href = attribute(html[/<a\b[^>]*>/m], "href").to_s
    href = href.sub(/\{%\s*include amazon\.html\s*%\}/, "")
    image = html[/<img\b[^>]*>/m]
    source = case href
             when /amazon\.com|amzn\.to/ then "amazon"
             when /etsy\.com/ then "etsy"
             when /creator-spring\.com|teespring\.com/ then "Spring"
             when /redbubble\.com/ then "Redbubble"
             end
    {
      "headline" => CGI.unescapeHTML(title.strip), "link" => href, "source" => source,
      "description" => html[%r{<span class="item-link">\s*(.*?)\s*</span>}m, 1],
      "photo" => attribute(image, "src")&.sub(%r{\A\.\./}, "/"),
      "img-alt" => attribute(image, "alt"), "width" => attribute(image, "width"),
      "height" => attribute(image, "height")
    }
  end

  def self.attribute(tag, name)
    value = tag&.match(/\b#{name}\s*=\s*(["'])(.*?)\1/m)
    CGI.unescapeHTML(value[2]) if value
  end

  def self.adapt_legacy_body(source, data, editorial)
    source = source.gsub(/^[ \t]*<br\s*\/?\s*>[ \t]*$/i, "")
    source = source.sub(LEGACY_QUOTE) do
      text, author = Regexp.last_match.captures
      data["approved_quote"] = {
        "text" => text.gsub(%r{</?[^>]+>}, "").strip,
        "author" => author.strip.sub(/\A[?–—―-]\s*/, "")
      }
      ""
    end
    source = source.sub(/\{%\s*include affiliate-disclosure\.html\s*%\}/) do
      data["approved_affiliate_disclosure"] = true
      ""
    end
    data["approved_affiliate_disclosure"] ||= data["approved_picks"].any? { |pick| %w[amazon etsy].include?(pick["source"]) }
    source = source.gsub(LEGACY_CHROME, "").sub(LEGACY_END, "")
    if source.match?(FAQ_BOUNDARY)
      data["approved_faq_id"] = "H15"
      data["approved_faqs"] = (1..data.fetch("faq-number", 4).to_i).filter_map do |n|
        next unless data["q#{n}"] && data["a#{n}"]

        { "question" => data["q#{n}"], "answer" => data["a#{n}"], "href" => data["a#{n}-link"] }
      end
      source = source.sub(FAQ_BOUNDARY, "")
    end
    if (heading = source.match(FINAL_HEADING))
      data["approved_final_title"] = heading[1]
      source = source.sub(FINAL_HEADING, "\n\n<!--sog-guide-final-->\n\n")
    end
    if (heading = source.match(BUYER_HEADING))
      before, after = heading.pre_match, heading.post_match
      body, final_body = after.split("<!--sog-guide-final-->", 2)
      ledgers = []
      intro = body.gsub(/^\|[^\n]+\|[ \t]*\n\|[-| :]+\|[ \t]*\n(?:\|[^\n]+\|[ \t]*(?:\n|\z))+/) do |table|
        headers, _rule, *rows = table.lines.map { |line| line.strip.split("|")[1..-1].map(&:strip) }
        title = headers.first.delete("*")
        ledgers << { "title" => title, "column" => headers.last.delete("*"),
                     "tone" => title == "What to Avoid" ? "caution" : "positive",
                     "rows" => rows.map { |label, detail| { "label" => label, "body" => detail } } }
        ""
      end
      data["approved_buyer"] = { "title" => heading[1], "id" => "H2", "intro" => intro.strip,
                                 "sections" => editorial["buyersGuideSections"], "ledgers" => ledgers }
      source = before + (final_body ? "\n\n<!--sog-guide-final-->\n\n#{final_body}" : "")
    end
    source
  end

  def self.adapt_structured(document)
    data = document.data
    data["approved_faqs"] = Array(data["faqs"]).select { |faq| faq["question"] && faq["answer"] }
    data["approved_faq_id"] = "faq" unless data["approved_faqs"].empty?
    buyer = data["buyersGuide"]
    if buyer || Array(data["buyingAdvice"]).any?
      buyer ||= { "title" => "Buying Advice", "intro" => data["buyingAdviceIntro"],
                  "sections" => Array(data["buyingAdvice"]).map { |note| note.merge("title" => note["label"]) } }
      ledgers = [["cheatSheet", "Cheat Sheet", "Details", "positive"],
                 ["lookFor", "What to Look For", "Why?", "positive"],
                 ["avoid", "What to Avoid", "Why Not?", "caution"]].filter_map do |field, title, column, tone|
        entries = Array(buyer[field])
        next if entries.empty?

        advice_list = entries.all? { |entry| entry.is_a?(String) }
        rows = entries.map do |entry|
          if entry.is_a?(String)
            { "label" => entry }
          else
            entry.merge("body" => entry["body"] || entry["recommendation"])
          end
        end
        { "title" => title, "column" => (column unless advice_list), "tone" => tone, "rows" => rows }
      end
      if buyer["intro"] || Array(buyer["sections"]).any? || ledgers.any?
        data["approved_buyer"] = buyer.merge("id" => "buyers-guide", "ledgers" => ledgers)
      end
    end
    groups = Array(data["sections"])
    entries = groups.flat_map do |section|
      section_lead = section.slice("id", "title", "intro")
      section_tip = section["curatorTip"] || section["tip"]
      section_lead["curatorTip"] = section_tip if section_tip
      Array(section["recommendations"]).map.with_index do |item, index|
        index.zero? ? item.merge("sectionLead" => section_lead) : item
      end
    end
    featured = data["editorsPick"]
    if featured.is_a?(Hash) && featured["target"]
      featured_id = featured["target"]
      target_item = entries.find { |e| e["id"] == featured_id }
      featured_rationale = featured["rationale"] || featured["description"] || target_item&.dig("description")
    elsif featured && featured["title"]
      featured_id = featured.fetch("id", "featured-pick")
      entries = [featured.merge("id" => featured_id)] + entries
      featured_rationale = featured["rationale"] || featured["description"]
    end
    data["approved_picks"] = entries.each_with_index.map do |item, index|
      image = item["image"] || {}
      body = render_curator_tips(item["description"], document.site)
      commerce({
        "id" => item.fetch("id"), "rank" => index + 1,
        "headline" => item["title"], "link" => item["url"],
        "source" => item["retailer"] || (item["affiliate"] ? nil : "scienceofgifts"),
        "description" => item["subtitle"], "body" => body, "sectionLead" => item["sectionLead"],
        "gg" => item["consideration"], "ideal" => item["bestFor"],
        "photo" => image["url"], "img-alt" => image["alt"], "width" => image["width"], "height" => image["height"],
        "imageFromProduct" => item["imageFromProduct"], "priceLabel" => item["priceLabel"], "price" => item["price"],
        "button" => item["button"], "asin" => item["asin"], "retailers" => item["retailers"],
        "curatorTip" => item["curatorTip"] || item["tip"],
        "orientation" => image["orientation"], "similarPicks" => item["similarPicks"],
        "recipients" => item["recipients"], "quickView" => item["quickView"], "specifications" => item["specifications"], "buyingConsiderations" => item["buyingConsiderations"]
      })
    end
    highlights = Array(data["quickPicks"]).map do |pick|
      target = pick["target"]
      target = featured_id if target == "editors-pick" && featured_id
      pick.merge("anchorId" => target)
    end
    data["approved_affiliate_disclosure"] = groups.any? do |section|
      Array(section["recommendations"]).any? { |item| item["affiliate"] }
    end || featured&.fetch("affiliate", false)
    data["approved_editorial"] = {
      "category" => data["category"], "recipients" => data["recipients"],
      "quickPicks" => { "items" => highlights },
      "editorsPick" => featured_id && { "anchorId" => featured_id, "rationale" => featured_rationale }
    }
  end
end

Jekyll::Hooks.register [:documents, :pages], :pre_render do |document|
  ApprovedGuide.adapt(document)
end
