// 验证码识别词表(决策卡 §3.3)。纯数据,按语言分组。
//
// 写法:直接写原文(带重音、大小写随意),匹配前与正文走同一套归一化。
// 拉丁/西里尔字母开头结尾的词按词边界匹配,所以词形变化要逐个列出;
// 末尾 `*` 表示只要求前边界(土耳其语这类黏着语的后缀)。中日韩泰阿按子串匹配。
//
// strong:单独出现即可认定「旁边这串就是码」;weak:只说明有验证意图;
// negative:这串数字另有归属(订单、电话、金额、促销码……),离候选更近时一票否决;
// 与正向词重叠时(`error code` 里的 `code`)正向词作废。
// codeNoun:只有弱关键词时,句子里的串必须直接挂在这类名词上才算码。
export default {
	strong: {
		en: [
			'verification code', 'verification codes', 'verify code', 'security code', 'confirmation code',
			'auth code', 'authentication code', 'access code', 'one-time', 'one time code',
			'otp', 'passcode', 'pin code', 'your code', 'login code', 'log-in code', 'sign-in code',
			'sign in code', 'code is', 'pin:', 'pin is'
		],
		zhHans: ['验证码', '校验码', '动态码', '动态密码', '确认码', '登录码', '安全码'],
		zhHant: ['驗證碼', '校驗碼', '動態碼', '動態密碼', '確認碼', '登入碼', '登錄碼', '安全碼', '認證碼'],
		ja: ['認証コード', '確認コード', '認証番号', 'セキュリティコード', 'セキュリティ コード', 'ワンタイムパスワード', 'ワンタイムコード', 'ログインコード', '検証コード'],
		ko: ['인증번호', '인증 번호', '인증코드', '인증 코드', '확인 코드', '확인코드', '보안 코드', '보안코드', '일회용 비밀번호'],
		es: ['código de verificación', 'código de seguridad', 'código de confirmación', 'código de acceso', 'código de un solo uso', 'tu código', 'su código'],
		pt: ['código de verificação', 'código de segurança', 'código de confirmação', 'código de acesso', 'seu código'],
		fr: ['code de vérification', 'code de sécurité', 'code de confirmation', 'code de connexion', 'code à usage unique', 'votre code'],
		de: [
			'bestätigungscode', 'sicherheitscode', 'verifizierungscode', 'verifikationscode', 'anmeldecode',
			'einmalcode', 'einmalkennwort', 'einmalpasswort', 'zugangscode', 'dein code', 'ihr code'
		],
		it: ['codice di verifica', 'codice di sicurezza', 'codice di conferma', 'codice di accesso', 'il tuo codice'],
		ru: ['код подтверждения', 'проверочный код', 'код проверки', 'код безопасности', 'одноразовый код', 'одноразовый пароль', 'код для входа', 'ваш код'],
		tr: ['doğrulama kod*', 'onay kod*', 'güvenlik kod*', 'tek kullanımlık şifre*'],
		vi: ['mã xác minh', 'mã xác nhận', 'mã xác thực', 'mã bảo mật', 'mã otp'],
		id: ['kode verifikasi', 'kode konfirmasi', 'kode keamanan', 'kode otp'],
		th: ['รหัสยืนยัน', 'รหัสความปลอดภัย', 'รหัส otp', 'รหัสผ่านครั้งเดียว'],
		ar: ['رمز التحقق', 'رمز التأكيد', 'رمز الأمان', 'كود التحقق', 'رمز الدخول'],
		nl: ['verificatiecode', 'bevestigingscode', 'beveiligingscode', 'inlogcode', 'eenmalige code'],
		pl: ['kod weryfikacyjny', 'kod potwierdzający', 'kod bezpieczeństwa', 'kod logowania', 'kod jednorazowy', 'twój kod']
	},
	weak: {
		en: [
			'code', 'codes', 'verify', 'verifying', 'verification', 'confirm', 'confirmation',
			'authenticate', 'authentication', 'login', 'log in', 'sign in', 'sign-in'
		],
		zhHans: ['验证', '确认', '登录'],
		zhHant: ['驗證', '確認', '登入', '登錄'],
		ja: ['認証', '確認', 'ログイン', 'コード'],
		ko: ['인증', '확인', '로그인'],
		es: ['código', 'verificar', 'verifica', 'confirmar', 'confirma'],
		fr: ['vérification', 'vérifier', 'vérifiez', 'confirmer', 'confirmez'],
		de: ['bestätigen', 'bestätige', 'bestätigung', 'verifizieren', 'anmelden'],
		it: ['codice', 'verifica', 'conferma'],
		ru: ['код', 'подтвердить', 'подтвердите', 'подтверждение'],
		tr: ['kodunuz', 'doğrula*'],
		vi: ['xác minh', 'xác nhận'],
		id: ['kode', 'verifikasi', 'konfirmasi'],
		th: ['รหัส', 'ยืนยัน'],
		ar: ['رمز', 'التحقق'],
		nl: ['verificatie', 'bevestig', 'bevestigen', 'inloggen'],
		pl: ['kod', 'potwierdź', 'zweryfikuj']
	},
	// `reference` 紧贴数字时按标签认(`reference number` 仍是负向)。
	codeNoun: {
		latin: ['code', 'código', 'codigo', 'codice', 'kode', 'kod', 'kodunuz', 'mã', 'reference'],
		other: ['код', '验证', '驗證', 'コード', '코드', 'รหัส', 'رمز']
	},
	negative: {
		en: [
			'phone', 'tel', 'telephone', 'fax', 'call us', 'calling', 'mobile',
			'order', 'orders', 'invoice', 'receipt', 'tracking', 'shipment', 'courier', 'waybill', 'parcel',
			'ticket', 'reference number',
			'street', 'suite', 'avenue', 'zip', 'postal',
			'amount', 'total',
			'promo', 'promo code', 'coupon', 'coupon code', 'discount', 'discount code', 'voucher', 'gift card',
			'error code', 'status code', 'zip code', 'postal code', 'country code', 'area code', 'product code', 'item code', 'referral code', 'tracking code', 'customer id', 'customer number', 'account id', 'account number', 'user id', 'user number', 'member id', 'member number', 'case id', 'case number'
		],
		zhHans: ['电话', '手机', '订单', '发票', '单号', '运单', '快递', '邮编', '门牌', '金额', '优惠码', '优惠券', '折扣', '邀请码', '错误代码', '错误码', '状态码', '邮政编码', '区号', '国家代码', '产品代码', '商品代码', '推荐码', '折扣码', '客户编号', '会员号', '会员编号', '工单号'],
		zhHant: ['電話', '手機', '訂單', '發票', '單號', '運單', '快遞', '郵編', '郵遞區號', '金額', '優惠碼', '優惠券', '邀請碼', '錯誤代碼', '錯誤碼', '狀態碼', '區號', '國家代碼', '產品代碼', '商品代碼', '推薦碼', '折扣碼', '客戶編號', '會員編號', '工單號'],
		ja: ['電話', '注文', '請求書', '伝票', '追跡', '郵便番号', '金額', 'クーポン', '割引', 'プロモーション', 'エラーコード', 'ステータスコード', '国番号', '市外局番', '商品コード', '紹介コード', '割引コード', 'お客様番号', '会員番号', '受付番号'],
		ko: ['전화', '주문', '송장', '운송장', '우편번호', '금액', '쿠폰', '할인', '오류 코드', '에러 코드', '상태 코드', '국가 번호', '지역 번호', '상품 코드', '추천 코드', '할인 코드', '고객번호', '회원번호'],
		es: ['pedido', 'factura', 'teléfono', 'envío', 'código postal', 'importe', 'cupón', 'descuento', 'código promocional', 'código de error', 'código de estado', 'código de país', 'código de área', 'código de producto', 'código de descuento', 'código de referido', 'código de seguimiento', 'número de cliente'],
		pt: ['pedido', 'encomenda', 'fatura', 'telefone', 'rastreio', 'rastreamento', 'código postal', 'cupom', 'desconto', 'código promocional', 'código de erro', 'código de status', 'código de país', 'código de área', 'código do produto', 'código de desconto', 'código de indicação', 'código de rastreio', 'número do cliente'],
		fr: ['commande', 'facture', 'téléphone', 'livraison', 'code postal', 'montant', 'code promo', 'réduction', 'code erreur', 'code d\'erreur', 'code pays', 'code produit', 'code de réduction', 'code de parrainage', 'code de suivi', 'numéro client'],
		de: [
			'bestellung', 'bestellnummer', 'rechnung', 'rechnungsnummer', 'telefon', 'sendungsnummer',
			'postleitzahl', 'betrag', 'gutschein', 'gutscheincode', 'rabatt', 'rabattcode',
			'fehlercode', 'statuscode', 'ländercode', 'vorwahl', 'produktcode', 'artikelnummer', 'aktionscode', 'empfehlungscode', 'kundennummer', 'mitgliedsnummer'
		],
		it: ['ordine', 'fattura', 'telefono', 'spedizione', 'importo', 'codice postale', 'codice sconto', 'codice promozionale', 'codice errore', 'codice di errore', 'codice prodotto', 'codice invito', 'codice di tracciamento', 'codice cliente', 'numero cliente'],
		ru: ['заказ', 'заказа', 'счет', 'телефон', 'трек-номер', 'сумма', 'промокод', 'скидка', 'индекс', 'код ошибки', 'код состояния', 'почтовый индекс', 'код страны', 'код города', 'код товара', 'реферальный код', 'номер клиента'],
		tr: ['sipariş*', 'fatura*', 'telefon*', 'kargo*', 'indirim*', 'tutar*', 'posta kodu', 'hata kod*', 'ülke kod*', 'ürün kod*', 'müşteri numar*'],
		vi: ['đơn hàng', 'hóa đơn', 'điện thoại', 'vận đơn', 'mã giảm giá', 'số tiền', 'mã lỗi', 'mã bưu chính', 'mã quốc gia', 'mã sản phẩm', 'mã giới thiệu', 'mã khách hàng'],
		id: ['pesanan', 'faktur', 'telepon', 'resi', 'diskon', 'promo', 'kode pos', 'kode error', 'kode kesalahan', 'kode negara', 'kode produk', 'kode referral', 'kode promo', 'nomor pelanggan'],
		th: ['คำสั่งซื้อ', 'ใบแจ้งหนี้', 'โทร', 'พัสดุ', 'ส่วนลด', 'รหัสข้อผิดพลาด', 'รหัสไปรษณีย์', 'รหัสประเทศ', 'รหัสสินค้า', 'รหัสโปรโมชั่น'],
		ar: ['طلبك', 'الطلب', 'فاتورة', 'هاتف', 'الشحنة', 'خصم', 'المبلغ', 'رمز الخطأ', 'الرمز البريدي', 'رمز البلد', 'رمز المنتج', 'رمز الخصم', 'رقم العميل'],
		nl: ['bestelling', 'factuur', 'telefoon', 'verzending', 'kortingscode', 'bedrag', 'postcode', 'foutcode', 'statuscode', 'landcode', 'netnummer', 'productcode', 'klantnummer', 'actiecode'],
		pl: ['zamówienie', 'zamówienia', 'faktura', 'telefon', 'przesyłka', 'kod rabatowy', 'kod pocztowy', 'kwota', 'kod błędu', 'kod kraju', 'kod produktu', 'kod polecający', 'numer klienta']
	}
};
