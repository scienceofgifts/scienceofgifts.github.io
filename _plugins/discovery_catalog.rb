# frozen_string_literal: true

require 'json'
require 'set'
require 'fileutils'

module ScienceOfGifts
  class DiscoveryCatalogGenerator < Jekyll::Generator
    safe true
    priority :low

    AMAZON_TAG = 'scienceofgift-20'
    PHOTO_PLACEHOLDER = '/assets/unified/product-photo-placeholder.svg'

    def generate(site)
      source_dir = site.source
      paris_path = File.join(source_dir, '_data', 'guide_editorial', 'paris.json')
      paris_json = File.exist?(paris_path) ? JSON.parse(File.read(paris_path, encoding: 'UTF-8')) : {}

      unresolved_keys = load_unresolved_image_keys(source_dir)
      site.data['unresolved_images'] = unresolved_keys.each_with_object({}) { |k, h| h[k] = true }
      @store_a_prices = site.data['store_a_prices'] || {}
      all_asins = Set.new

      raw_items = []
      placeholder_items = []
      site.posts.docs.each do |doc|
        fm = doc.data
        next unless fm['layout'] == 'approved-gift-guide'

        guide_file = File.basename(doc.path)
        recs = extract_recommendations(fm, paris_json)
        recs.each do |r|
          collect_asins(r, all_asins)
          id = r['id'].to_s
          img_url = r.dig('image', 'url').to_s
          if img_url.empty? || unresolved_keys.include?("#{guide_file}::#{id}")
            placeholder_items << normalize_raw_item(r, fm, PHOTO_PLACEHOLDER)
          elsif catalog_image?(source_dir, img_url)
            raw_items << normalize_raw_item(r, fm, img_url)
          end
        end
      end

      dedup = {}
      raw_items.each do |item|
        key = item['canonicalKey']
        if dedup.key?(key)
          existing = dedup[key]
          existing['sourceGuides'] << item['sourceGuides'].first
          existing['isEditorsPick'] ||= item['isEditorsPick']
          existing['recipients'] = (existing['recipients'] + item['recipients']).uniq
        else
          dedup[key] = item
        end
      end

      by_lookup = {}
      dedup.each_value do |item|
        by_lookup[item['title'].downcase] = item
        by_lookup[item['id'].downcase] = item
        item['aliases'].each { |a| by_lookup[a.downcase] = item }
      end

      # Keep existing curated selections and real photographs on duplicate products.
      placeholder_items.each { |item| dedup[item['canonicalKey']] ||= item }
      catalog = dedup.values
      men_catalog = catalog.select { |i| %w[men both].include?(i['audience']) }
      women_catalog = catalog.select { |i| %w[women both].include?(i['audience']) }

      site.data['discovery_catalog'] = {
        'all' => catalog,
        'men' => men_catalog,
        'women' => women_catalog,
        'by_lookup' => by_lookup,
      }
      site.data['amazon_asins'] = all_asins.to_a.sort
    end

    def collect_asins(r, set)
      [r['asin'], r['url']].each do |val|
        if val.to_s =~ /\A([A-Z0-9]{10})\z/i
          set << $1.upcase
        elsif val.to_s =~ %r{/(?:dp|gp/product|gp/aw/d)/([A-Z0-9]{10})}i
          set << $1.upcase
        end
      end
      Array(r['retailers']).each do |o|
        [o['asin'], o['url']].each do |val|
          if val.to_s =~ /\A([A-Z0-9]{10})\z/i
            set << $1.upcase
          elsif val.to_s =~ %r{/(?:dp|gp/product|gp/aw/d)/([A-Z0-9]{10})}i
            set << $1.upcase
          end
        end
      end
    end

    private

    def catalog_image?(source_dir, image_url)
      return true if image_url.match?(%r{\Ahttps://images\.scienceofgifts\.com/products/[a-z0-9-]+\.webp\z})

      disk_image = File.join(source_dir, image_url.sub(%r{\A/}, ''))
      File.file?(disk_image) && File.size(disk_image) > 500
    end

    def load_unresolved_image_keys(source_dir)
      keys = Set.new
      local_master = File.join(source_dir, 'scripts', 'master-image-replacements.json')
      editorial_master = 'C:/Users/Datta/Desktop/science-of-gifts-editorial/master-image-replacements.json'
      master_path = File.exist?(local_master) ? local_master : editorial_master
      return keys unless File.exist?(master_path)

      JSON.parse(File.read(master_path, encoding: 'UTF-8')).each do |entry|
        next if entry['status'] == 'resolved'

        keys << "#{entry['guideFilename']}::#{entry['productId']}"
      end
      keys
    rescue StandardError
      keys
    end

    def extract_recommendations(fm, paris_json)
      recs = []
      ep = fm['editorsPick'].is_a?(Hash) ? fm['editorsPick'] : nil
      ep_target = ep && ep['target'].to_s.strip
      if ep && ep['title'].to_s.strip != ''
        recs << ep.merge('id' => ep['id'] || 'featured-pick', '_is_editors_pick' => true)
      end
      Array(fm['sections']).each do |sec|
        Array(sec['recommendations']).each do |r|
          next if r['title'].to_s.strip.empty?

          r_item = (ep_target && !ep_target.empty? && r['id'].to_s == ep_target) ? r.merge('_is_editors_pick' => true) : r
          recs << r_item
        end
      end
      if recs.empty? && fm['guideEditorial'] == 'paris'
        (1..30).each do |i|
          key = "item#{i}"
          next unless fm["#{key}-headline"]

          p_pick = paris_json.dig('picks', "pick-#{i}") || {}
          link = fm["#{key}-link"].to_s
          asin = link[%r{/(?:dp|gp/product)/([A-Z0-9]{10})}i, 1]
          img_base = fm["#{key}-img"].to_s
          img_url = img_base.empty? ? '' : "/assets/#{img_base}.jpg"
          recs << {
            'id' => (i == 1 ? 'editors-pick' : "pick-#{i}"),
            'title' => fm["#{key}-headline"],
            'url' => link,
            'retailer' => fm["#{key}-source"],
            'asin' => asin,
            'buy_text' => fm["#{key}-buy-text"],
            'priceLabel' => p_pick['priceLabel'],
            'description' => fm["#{key}-description"],
            'consideration' => fm["#{key}-gg"],
            'bestFor' => fm["#{key}-ideal"],
            'image' => { 'url' => img_url, 'alt' => fm["#{key}-img-alt"] },
            'specifications' => p_pick['specifications'],
            'buyingConsiderations' => p_pick['buyingConsiderations'],
            'retailers' => p_pick['retailers'],
            'recipients' => p_pick['recipients'],
            '_is_editors_pick' => (i == 1),
          }
        end
      end
      recs
    end

    def ensure_amazon_tag(url)
      return '' if url.to_s.strip.empty?
      return url unless url.include?('amazon.')

      url.include?('tag=') ? url.gsub(/tag=[^&]+/, "tag=#{AMAZON_TAG}") : (url.include?('?') ? "#{url}&tag=#{AMAZON_TAG}" : "#{url}?tag=#{AMAZON_TAG}")
    end

    def parse_lowest_usd(label)
      m = label.to_s.match(/\$(\d+(?:\.\d+)?)/)
      m ? m[1].to_f : nil
    end

    def normalize_raw_item(r, fm, img_url)
      id = r['id'].to_s
      title = r['title'].to_s.strip
      url = r['url'].to_s.strip
      asin = r['asin'].to_s.strip
      asin = url[%r{/(?:dp|gp/product|gp/aw/d)/([A-Z0-9]{10})}i, 1].to_s if asin.empty?
      asin = asin.empty? ? nil : asin.upcase

      retailer = r['retailer'].to_s.strip.downcase
      retailer = 'amazon' if retailer.empty? && (asin || url.include?('amazon.com'))
      retailer = 'scienceofgifts' if retailer.empty? && url.include?('shop.scienceofgifts.com')
      retailer = 'etsy' if retailer.empty? && url.include?('etsy.com')
      is_original = retailer == 'scienceofgifts'

      price_label = r['priceLabel']
      price_label = "$#{r['price']}" if !price_label && r['price'] && retailer != 'amazon'
      if !price_label && r['buy_text'].is_a?(String) && r['buy_text'].include?('|') && retailer != 'amazon'
        price_label = r['buy_text'].split('|', 2).last.strip
      end
      price_label = nil if retailer == 'amazon'

      offers = build_offers(r, url, retailer, asin, price_label, is_original)
      primary_offer = offers.first

      verified_price_label = nil
      verified_price_source = nil
      verified_offer = offers.find { |o| !o['isAmazon'] && o['formattedPrice'] }
      if verified_offer
        verified_price_label = verified_offer['formattedPrice']
        verified_price_source = verified_offer['name']
      end

      retailer_label = if is_original
        'Science of Gifts Original'
      elsif primary_offer
        primary_offer['name']
      elsif !retailer.empty?
        retailer.capitalize
      else
        'Curated Retailer'
      end

      text = "#{title} #{r['subtitle']} #{r['description']} #{r['bestFor']} #{r['consideration']} #{fm['title']}".downcase
      guide_url = fm['permalink'].to_s
      audience = classify_audience(text, guide_url)
      interests = classify_interests(text)
      appeals = classify_appeals(text)
      gift_type = classify_gift_type(text, is_original)
      usd = parse_lowest_usd(verified_price_label)
      budget_tier = classify_budget(usd, asin)

      editorial_note = first_sentence(r['consideration'].to_s.strip)
      editorial_note = first_sentence(r['description'].to_s.strip) if editorial_note.empty?

      canonical_key = if asin
        "asin:#{asin}"
      elsif !url.empty?
        "url:#{url.sub(/\?tag=[^&]+/, '').sub(%r{/\z}, '').downcase}"
      else
        "title:#{title.downcase.gsub(/[^a-z0-9]+/, ' ').strip}"
      end

      {
        'id' => id,
        'canonicalKey' => canonical_key,
        'title' => title,
        'subtitle' => r['subtitle'].to_s.strip,
        'audience' => audience,
        'interests' => interests,
        'appeals' => appeals,
        'giftType' => gift_type,
        'budgetTier' => budget_tier,
        'verifiedMinUsd' => usd,
        'verifiedPriceLabel' => verified_price_label,
        'verifiedPriceSource' => verified_price_source,
        'retailerLabel' => retailer_label,
        'isOriginal' => is_original,
        'asin' => asin,
        'primaryOffer' => primary_offer,
        'offers' => offers,
        'sourceGuideTitle' => fm['title'].to_s,
        'sourceGuideUrl' => guide_url,
        'reviewHref' => "#{guide_url}##{id}",
        'reviewIsExternal' => false,
        'imageSrc' => img_url,
        'imageAlt' => img_url == PHOTO_PLACEHOLDER ? '' : (r.dig('image', 'alt').to_s.strip.empty? ? title : r.dig('image', 'alt').to_s.strip),
        'editorialNote' => editorial_note,
        'description' => r['description'].to_s.strip,
        'bestFor' => r['bestFor'].to_s.strip,
        'consideration' => r['consideration'].to_s.strip,
        'fullParagraphs' => r['description'].to_s.strip.split(/\n\n+/).reject(&:empty?),
        'specifications' => Array(r['specifications']),
        'buyingConsiderations' => Array(r['buyingConsiderations']),
        'recipients' => Array(r['recipients']),
        'isEditorsPick' => r['_is_editors_pick'] == true,
        'aliases' => build_aliases(title),
        'sourceGuides' => [{
          'title' => fm['title'].to_s,
          'url' => guide_url,
          'recommendationId' => id,
          'directReviewUrl' => "#{guide_url}##{id}",
        }],
      }
    end

    def build_offers(r, url, retailer, asin, price_label, is_original)
      list = Array(r['retailers'])
      if list.any?
        return list.map do |o|
          o_url = o['url'].to_s
          o_ret = o['retailer'].to_s.downcase
          is_amz = o_ret == 'amazon' || !o['asin'].to_s.empty? || o_url.include?('amazon.')
          is_orig = o_ret == 'scienceofgifts' || o_url.include?('shop.scienceofgifts.com')
          store_a_fp = is_orig ? store_a_price_for(o_url) : nil
          fp = is_amz ? nil : (store_a_fp || o['priceLabel'])
          name = o['name'].to_s.strip
          name = is_amz ? 'Amazon' : (is_orig ? 'Science of Gifts' : (o_ret.empty? ? 'Retailer' : o_ret.capitalize)) if name.empty?
          cta = if is_amz
            'Check Price'
          elsif is_orig
            fp ? "Shop · #{fp}" : 'Shop Now'
          elsif fp
            "#{o['label'] || "View on #{name}"} · #{fp}"
          else
            o['label'] || "View on #{name}"
          end
          {
            'name' => name,
            'url' => is_amz ? ensure_amazon_tag(o_url) : o_url,
            'rel' => is_orig ? 'noopener' : 'nofollow sponsored noopener',
            'formattedPrice' => fp,
            'ctaLabel' => cta,
            'isAmazon' => is_amz,
            'isOriginal' => is_orig,
            'asin' => o['asin'] || (is_amz ? o_url[%r{/(?:dp|gp/product)/([A-Z0-9]{10})}i, 1] : nil),
          }
        end
      end

      return [] if url.empty?

      is_amz = retailer == 'amazon' || !asin.nil?
      store_a_fp = is_original ? store_a_price_for(url) : nil
      effective_price = store_a_fp || price_label
      name = is_amz ? 'Amazon' : (is_original ? 'Science of Gifts' : (retailer.empty? ? 'Retailer' : retailer.capitalize))
      cta = if is_amz
        'Check Price'
      elsif is_original
        effective_price ? "Shop · #{effective_price}" : 'Shop Now'
      elsif effective_price
        "View on #{name} · #{effective_price}"
      else
        "View on #{name}"
      end
      [{
        'name' => name,
        'url' => is_amz ? ensure_amazon_tag(url) : url,
        'rel' => is_original ? 'noopener' : 'nofollow sponsored noopener',
        'formattedPrice' => is_amz ? nil : effective_price,
        'ctaLabel' => cta,
        'isAmazon' => is_amz,
        'isOriginal' => is_original,
        'asin' => asin,
      }]
    end

    def store_a_price_for(url)
      m = url.to_s.match(%r{shop\.scienceofgifts\.com(?:/en-usd)?/products/([^/?#]+)}i)
      return nil unless m && @store_a_prices.is_a?(Hash)

      @store_a_prices.dig(m[1], 'priceLabel')
    end

    def build_aliases(title)
      aliases = []
      aliases << 'Marshall Portable Speaker' if title.include?('Marshall Emberton')
      aliases << 'Bose Noise Canceling Headset' if title.include?('Bose QuietComfort')
      aliases << 'GoPro Hero11 Black' if title.include?('GoPro HERO13')
      aliases
    end

    def first_sentence(text)
      return '' if text.empty?

      clean = text.gsub(/\[([^\]]+)\]\([^)]+\)/, '\1').gsub(/\s+/, ' ').strip
      return clean if clean.length <= 165

      "#{clean[0, 162].sub(/\s+\S*\z/, '')}..."
    end

    def classify_audience(text, guide_url)
      exp_men = text.match?(/\b(men'?s|for him|boyfriend|husband|dad|father|groom|groomsmen|beard|shaving|menswear|man cave|brother)\b/) ||
                ['/cool-gifts-for-men/', '/boyfriend-gifts/'].include?(guide_url)
      exp_women = text.match?(/\b(women'?s|for her|girlfriend|wife|mom|mother|bride|bridesmaid|necklace|earrings|bracelet|jewelry dish|tote bag|sister)\b/)
      if exp_men && !exp_women
        return 'men' if text.match?(/\b(beard|shaving|men'?s jacket|for him|boyfriend|husband|dad|father|groomsmen|man cave|men'?s)\b/)
      elsif exp_women && !exp_men
        return 'women' if text.match?(/\b(women'?s|for her|girlfriend|wife|mom|mother|necklace|earrings|bracelet|jewelry dish)\b/)
      end
      'both'
    end

    def classify_interests(text)
      list = []
      list << 'music-audio' if text.match?(/\b(vinyl|record|turntable|guitar|drum|music|jazz|blues|classical|dylan|beatles|stones|pink floyd|metallica|sheeran|singer)\b/)
      list << 'books-writing' if text.match?(/\b(book|novel|author|writer|reading|journal|notebook|cookbook|biography|history|literature)\b/)
      list << 'travel-culture' if text.match?(/\b(paris|japan|hawaii|new york|new orleans|texas|travel|map|passport|luggage|beach|atlas)\b/)
      list << 'food-drink' if text.match?(/\b(coffee|espresso|tea|cocktail|whiskey|bourbon|wine|kitchen|cooking|baking|flask|mug|tumbler|glass)\b/)
      list << 'games-puzzles' if text.match?(/\b(puzzle|game|chess|mystery|board game|dart|playing cards|lego)\b/)
      list << 'outdoor-adventure' if text.match?(/\b(camping|hiking|fishing|outdoor|bushcraft|survival|knife|lantern|compass)\b/)
      list << 'art-design-film' if text.match?(/\b(art|watercolor|print|poster|sculpture|ceramic|design|architecture|photography|cinema|film)\b/)
      list << 'animals-nature' if text.match?(/\b(dog|puppy|pet|panda|elephant|turtle|wolf|dinosaur|animal)\b/)
      list << 'sports-wellness' if text.match?(/\b(boxing|racing|soccer|fitness|workout|training|gym|yoga)\b/)
      list << 'tech-gear' if text.match?(/\b(bluetooth|speaker|headphone|smartwatch|camera|gopro|led|lamp|usb|wireless|tech)\b/)
      list << 'lifestyle-curated' if list.empty?
      list
    end

    def classify_appeals(text)
      list = []
      list << 'practical' if text.match?(/\b(leather|tool|organizer|insulated|stainless|waterproof|durable|everyday|practical)\b/)
      list << 'sentimental' if text.match?(/\b(personalized|engraved|custom|keepsake|memory|handcrafted|artisan|vintage)\b/)
      list << 'creative' if text.match?(/\b(art|watercolor|illustration|creative|hand-painted|design|craft)\b/)
      list << 'humorous' if text.match?(/\b(funny|humor|hilarious|pun|sarcastic|novelty|quirky)\b/)
      list << 'luxury' if text.match?(/\b(premium|luxury|artisan|collectible|limited|crystal|sterling|handcrafted)\b/)
      list << 'practical' if list.empty?
      list
    end

    def classify_gift_type(text, is_original)
      return 'original-merch' if is_original
      return 'book-media' if text.match?(/\b(book|cookbook|guide|manual|hardcover|paperback|journal|notebook)\b/)
      return 'wearable-carry' if text.match?(/\b(t-shirt|shirt|hoodie|sweatshirt|jacket|cap|hat|socks|necklace|bracelet|watch|wallet|backpack|bag)\b/)
      return 'food-drink-ware' if text.match?(/\b(mug|glass|tumbler|decanter|teapot|flask|coaster)\b/)
      return 'home-desk' if text.match?(/\b(lamp|clock|poster|print|blanket|pillow|figurine|dish|throw)\b/)
      return 'experience-kit' if text.match?(/\b(kit|set|game|puzzle|maker|brewer)\b/)

      'hobby-gear'
    end

    def classify_budget(usd, asin)
      return asin ? 'live-amazon' : 'check-price' if usd.nil?
      return 'under-25' if usd < 25
      return '25-50' if usd < 50
      return '50-100' if usd < 100

      'over-100'
    end
  end
end

Jekyll::Hooks.register :site, :post_write do |site|
  catalog = site.data['discovery_catalog']
  next unless catalog

  out_dir = File.join(site.dest, 'assets', 'unified')
  FileUtils.mkdir_p(out_dir)
  File.write(File.join(out_dir, 'discovery-catalog-men.json'), JSON.generate(catalog['men']), encoding: 'UTF-8')
  File.write(File.join(out_dir, 'discovery-catalog-women.json'), JSON.generate(catalog['women']), encoding: 'UTF-8')
  asins = Array(site.data['amazon_asins'])
  File.write(File.join(out_dir, 'amazon-asins.json'), JSON.generate({ 'count' => asins.size, 'asins' => asins }), encoding: 'UTF-8')
end
