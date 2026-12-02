Jekyll::Hooks.register :documents, :pre_render do |document|
  next unless document.data["layout"] == "unified-affiliate-guide"
  next if document.data.key?("legacy_recommendations")

  rows = {}
  document.data.each do |key, value|
    field = /\Aitem(\d+)-(.+)\z/.match(key)
    next unless field

    rank = field[1].to_i
    (rows[rank] ||= { "rank" => rank })[field[2]] = value
  end
  document.data["legacy_recommendations"] = rows.sort.map(&:last) unless rows.empty?
end
