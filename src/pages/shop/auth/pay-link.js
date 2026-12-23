import ShopLayout from "src/layouts/shop/ShopLayout";
import PayLinkView from "src/views/shop/order/PayLinkView";

// 링크결제 기다리는 화면 — 결제 결과(pay-result)처럼 프레임 구분 없는 공용 화면 한 벌이다.
const PayLink = () => <PayLinkView />;

PayLink.getLayout = (page) => <ShopLayout>{page}</ShopLayout>;
export default PayLink;
